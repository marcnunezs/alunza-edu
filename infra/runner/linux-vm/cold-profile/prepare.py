"""Derive a fresh private kit offline, retaining frozen .13 runner, kernel and store."""
import argparse
import hashlib
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess

PARENT = '431241339773326e5df1f66614e5dad709c471cd9d2abe87b9e27f3a1cf020d8'
GUEST = 'dc4ceadd3ed793933c835482ab86ddf8b6a763cf4b336eea2c4fd7977c914ded'
FIRMWARE = '324775635733fb9f8a2628a99af288ddae256b29daf253254bb5dea64064e0f0'
BASE_BROKER = '9d6b71d6ad75f50b43faaa538c786b132dd35ada49be10c869d3a6d00c168a17'
HERE = Path(__file__).resolve().parent


def require(ok):
    if not ok:
        raise ValueError('Cold profile source or readback mismatch')


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def derive_guest(original,static_bundle=False):
    require(hashlib.sha256(original).hexdigest()==GUEST)
    text=original.decode('utf-8')
    start=text.index("    fs.mkdirSync('/run/alunza-docker-store'")
    end=text.index('    const envelope = {',start)
    text=text[:start]+"""    // The private engine has started in the executor slice during boot.
    dockerStarted = true;
    const { dockerRead, waitForEngine } = require('./engine-http.cjs');
    const info = await waitForEngine(remaining);
    assert.deepEqual(await dockerRead('/containers/json?all=1', remaining()), []);
"""+text[end:]
    line="    assert.equal(cli('docker', ['ps', '-aq'], true), '');"
    require(text.count(line)==1)
    text=text.replace(line,"    assert.deepEqual(await dockerRead('/containers/json?all=1', remaining(true)), []);")
    if static_bundle:
        require(text.count("const bundleRoot = '/run/runner-dist';")==1)
        text=text.replace("const bundleRoot = '/run/runner-dist';","const bundleRoot = '/opt/alunza-single/runner-dist';")
        start=text.index('    fs.mkdirSync(bundleRoot,')
        end=text.index('    verifyExtractedBundle(manifest, bundleRoot);',start)
        text=text[:start]+text[end:]
    return text.encode('utf-8')


def debugfs(image,command,cwd,write=False):
    result=subprocess.run(['debugfs',*(['-w'] if write else []),'-R',command,str(image)],
                          cwd=cwd,capture_output=True,check=True,timeout=60)
    return result.stdout


def early_guest_unit(service):
    previous='After=basic.target'
    require(service.count(previous)==1)
    return service.replace(previous,
        'DefaultDependencies=no\nRequires=alunza-single-docker.service\n'
        'After=alunza-single-docker.service alunzasingleexecutor.slice systemd-remount-fs.service\n'
        'Before=shutdown.target\nConflicts=shutdown.target')


def early_engine_unit(unit):
    require(unit.count('dev-nvme0n1.device ')==2 and unit.count('ExecStartPre=/usr/bin/mkdir')==1)
    return unit.replace('dev-nvme0n1.device ','').replace('ExecStartPre=/usr/bin/mkdir',
        'ExecStartPre=/bin/sh /opt/alunza-single/wait-store.sh\nExecStartPre=/usr/bin/mkdir')


def prepare(source,output,early_devtmpfs=False,virtio_receipts=False):
    os.umask(0o077)
    source=source.resolve(strict=True)
    require(digest(source/'guest-manifest.json')==PARENT)
    data=json.loads((source/'guest-manifest.json').read_bytes())
    require(set(data['files'])=={'kernel','root.img','docker-store.img'} and data['guestEntrypointSha256']==GUEST)
    require(data['runtime']['runtimeName']=='alunza-crun' and data['runtime']['runtimePath']=='/usr/local/bin/crun')
    output.mkdir(mode=0o700,exist_ok=False)
    output=output.resolve()
    staging=output/'install'
    staging.mkdir(mode=0o700)
    for name,entry in data['files'].items():
        item=source/name
        require(stat.S_ISREG(item.lstat().st_mode) and item.stat().st_nlink==1 and digest(item)==entry['sha256'])
        subprocess.run(['cp','--reflink=auto','--sparse=always','--',str(item),str(output/name)],check=True)
        require(digest(output/name)==entry['sha256'])
    guest='/opt/alunza-single/'
    system='/etc/systemd/system/'
    image=output/'root.img'
    debugfs(image,'dump '+guest+'guest.cjs original.cjs',staging)
    debugfs(image,'dump '+system+'alunza-single.target original.target',staging)
    require(not virtio_receipts or early_devtmpfs)
    (staging/'guest.cjs').write_bytes(derive_guest((staging/'original.cjs').read_bytes(),virtio_receipts))
    target=(staging/'original.target').read_text()
    line='Requires=basic.target alunza-single.service'
    require(target.count(line)==1)
    (staging/'alunza-single.target').write_text(target.replace(line,line+' alunza-single-docker.service'))
    install={'guest.cjs':guest,'engine-http.cjs':guest,'alunza-single-docker.service':system,'alunza-single.target':system}
    if early_devtmpfs:
        debugfs(image,'dump '+system+'alunza-single.service original.service',staging)
        early=early_guest_unit((staging/'original.service').read_text())
        if virtio_receipts:
            require(early.count('TTYPath=/dev/ttyS0')==1)
            early=early.replace('TTYPath=/dev/ttyS0','TTYPath=/dev/hvc0')
        (staging/'alunza-single.service').write_text(early)
        install.update({'alunza-single.service':system,'wait-store.sh':guest})
    for name,folder in install.items():
        if name in ('engine-http.cjs','alunza-single-docker.service','wait-store.sh'):
            if early_devtmpfs and name=='alunza-single-docker.service':
                (staging/name).write_text(early_engine_unit((HERE/name).read_text()))
            else:
                (staging/name).write_bytes((HERE/name).read_bytes())
            require(b'Inode:' not in debugfs(image,'stat '+folder+name,staging))
        else:
            debugfs(image,'rm '+folder+name,staging,True)
        debugfs(image,'write '+name+' '+folder+name,staging,True)
        debugfs(image,'dump '+folder+name+' verify-'+name,staging)
        require(digest(staging/name)==digest(staging/('verify-'+name)))
    for name,key in [('runner.tar.gz','bundleSha256'),('runner-bundle.json','bundleManifestSha256'),('protocol.cjs','guestProtocolSha256')]:
        debugfs(image,'dump '+guest+name+' '+name,staging)
        require(digest(staging/name)==data[key])
    if virtio_receipts:
        spec=spec_from_file_location('sealed_runner_tree',HERE/'sealed_bundle.py')
        module=module_from_spec(spec);spec.loader.exec_module(module)
        module.install(staging,image)
    output_files={name:{'bytes':(output/name).stat().st_size,'sha256':digest(output/name)} for name in data['files']}
    require(all(digest(source/name)==v['sha256'] for name,v in data['files'].items()))
    profile='cold-devtmpfs-engine-qboot-v2' if early_devtmpfs else 'cold-early-engine-qboot-v1'
    if virtio_receipts:profile='cold-virtio-sealed-runner-qboot-v3'
    result={**data,'sourceKitManifestSha256':PARENT,'coldProfile':profile,'firmwareSha256':FIRMWARE,
            'guestEntrypointSha256':digest(staging/'guest.cjs'),'files':output_files,
            'guestSupportFiles':{**data['guestSupportFiles'],**{folder+name:digest(staging/name) for name,folder in install.items() if name!='guest.cjs'}}}
    (output/'guest-manifest.json').write_text(json.dumps(result,sort_keys=True,indent=2)+'\n')
    return {'manifestSha256':digest(output/'guest-manifest.json'),'guestSha256':result['guestEntrypointSha256'],
            'firmwareSha256':FIRMWARE,'image':result['capsuleImageId']}


def install_runtime(destination,virtio_receipts=False):
    """Place the measured slots broker and guardian beside the opt-in firmware wrapper."""
    os.umask(0o077)
    sources={'broker_base.py':(HERE.parent/'broker.py',BASE_BROKER),
             'protocol.py':(HERE.parent/'protocol.py','e82eb1715a22eec535688e30bbf8b7772b97dcebbf7aa251e9940b2607b7488d'),
             'slots_broker.py':(HERE.parent/'slots_broker.py','784a14da703b7687500310b9d651b6b30b3ae50f364407222a4377371a523dfd'),
             'broker.py':(HERE/'firmware_broker.py','c9a40e5ebb46f8fbf8c3d69b39a8998b0bad2ee36673cd07e870847a4f221b4e')}
    if virtio_receipts:
        sources['firmware_broker.py']=sources['broker.py']
        sources['broker.py']=(HERE/'virtio_broker.py','d865ce1ed3249ded4c8215605e63f515ce870475015db6e8ec1a0e59046047d6')
    require(all(digest(path)==sha for path,sha in sources.values()))
    destination.mkdir(mode=0o700,exist_ok=False)
    for name,(path,sha) in sources.items():
        shutil.copyfile(path,destination/name)
        require(digest(destination/name)==sha)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--early-devtmpfs',action='store_true')
    parser.add_argument('--virtio-receipts',action='store_true',help='use hvc0 for receipts and verify the pre-extracted frozen bundle')
    parser.add_argument('--runtime-out',type=Path,help='new private directory for the matching broker entrypoints')
    args=parser.parse_args()
    if args.runtime_out:
        install_runtime(args.runtime_out,args.virtio_receipts)
    print(json.dumps(prepare(args.source,args.out,args.early_devtmpfs or args.virtio_receipts,args.virtio_receipts)))
