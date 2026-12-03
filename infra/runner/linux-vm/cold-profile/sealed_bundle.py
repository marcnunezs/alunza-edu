"""Install verified regular files from the digest-pinned runner inventory."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import tarfile


def require(ok):
    if not ok:
        raise ValueError('Invalid sealed runner tree')


def archive_tree(archive, inventory, tree):
    members={}
    for row in inventory:
        name=row['path']
        require(isinstance(name,str))
        parts=name.split('/')
        require(re.fullmatch(r'[A-Za-z0-9_@./-]+',name) and
                all(p and p not in ('.','..') for p in parts) and
                name not in members and type(row['bytes']) is int and 0<=row['bytes']<=1048576 and
                re.fullmatch('[a-f0-9]{64}',row['sha256']))
        members[name]=row
    require(0<len(members)<=2048 and sum(r['bytes'] for r in members.values())<=16*1024**2)
    dirs={str(p) for name in members for p in PurePosixPath(name).parents if str(p)!='.'}
    require(dirs.isdisjoint(members))
    tree.mkdir(mode=0o700,exist_ok=False)
    all_dirs=sorted(dirs,key=lambda d:(len(PurePosixPath(d).parts),d))
    for name in all_dirs:(tree/name).mkdir(mode=0o700)
    seen=set()
    with tarfile.open(archive,'r:gz') as package:
        for entry in package:
            name=entry.name
            require(name in members and name not in seen and entry.isreg() and
                    not entry.linkname and entry.size==members[name]['bytes'])
            with package.extractfile(entry) as src: raw=src.read(entry.size+1)
            require(len(raw)==entry.size and hashlib.sha256(raw).hexdigest()==members[name]['sha256'])
            with (tree/name).open('xb') as dst:dst.write(raw)
            seen.add(name)
    require(seen==set(members))
    return all_dirs,members


def install(staging,image):
    catalog=json.loads((staging/'runner-bundle.json').read_bytes())
    tree=staging/'tree'
    dirs,members=archive_tree(staging/'runner.tar.gz',catalog['inventory'],tree)
    dest='/opt/alunza-single/runner-dist'
    commands=['mkdir '+dest]+['mkdir '+dest+'/'+d for d in dirs]
    commands.extend('write tree/'+n+' '+dest+'/'+n for n in sorted(members))
    check=staging/'readback'
    check.mkdir(mode=0o700)
    commands.append('rdump '+dest+' readback')
    (staging/'install-tree.commands').write_text('\n'.join(commands)+'\n')
    subprocess.run(['debugfs','-w','-f','install-tree.commands',str(image)],cwd=staging,
                   capture_output=True,check=True,timeout=75)
    recovered=check/'runner-dist'
    observed={}
    for item in recovered.rglob('*'):
        info=item.lstat()
        if stat.S_ISDIR(info.st_mode):continue
        require(stat.S_ISREG(info.st_mode) and info.st_nlink==1)
        observed[item.relative_to(recovered).as_posix()]=hashlib.sha256(item.read_bytes()).hexdigest()
    require(observed=={n:r['sha256'] for n,r in members.items()})
