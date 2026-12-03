targetScope = 'resourceGroup'

param location string = resourceGroup().location
param environmentName string
param registryName string
param identityName string
param apiName string
param jobName string
param webOrigin string
param authOrigin string
@minLength(40)
@maxLength(40)
param releaseId string
// Renderer validates lower-case alphanumeric; change for a configuration-only
// rollout of the same immutable image. No deployment is triggered by this value.
@maxLength(8)
param rolloutId string = ''
param approvedUntil string
@minValue(1)
@maxValue(265000)
param budgetClp int
// First deploy the registry/environment only, then push the tested digest and
// deploy workloads. Creating infrastructure never starts the manual Job.
param deployWorkloads bool = false
param deployJob bool = false
param apiImage string = ''
param jobImage string = ''
@secure()
param databaseUrl string = ''
@secure()
param databaseSslCa string = ''
@secure()
param jobManifest string = ''
@secure()
param vercelToken string = ''
@secure()
param aiAzureApiKey string = ''
@allowed(['api-key', 'managed-identity'])
param aiAuthMode string = 'managed-identity'
param aiResourceId string = ''
param aiEmbeddingModel string = ''
param aiGenerationModel string = ''
param aiConfigurationId string = ''
param materialsWorkerEnabled bool = false
@allowed(['api-key', 'managed-identity'])
param materialsAuthMode string = 'managed-identity'
param materialsAzureEndpoint string = ''
param materialsEmbeddingDeployment string = ''
param materialsEmbeddingModel string = ''
param materialsEmbeddingDimensions int = 0
param materialsConfigurationId string = ''
@secure()
param materialsStorageKey string = ''
@secure()
param materialsAzureApiKey string = ''
param sandboxImage string = ''
param sandboxRegion string = ''
param sandboxTeamId string = ''
param sandboxProjectId string = ''
// Admission and recovery are independently switchable during a rollback.
// Recovery keeps one API replica alive even after new work is disabled.
param practiceRunnerEnabled bool = false
@allowed(['docker', 'vercel'])
param practiceRunnerProvider string = 'docker'
param sandboxRecoveryEnabled bool = false
@secure()
param sandboxCampaign string = ''
@allowed(['probe:ai', 'probe:sandbox'])
param jobOperation string = 'probe:ai'
@minValue(60)
@maxValue(3640)
param jobTimeoutSeconds int = 3640

var tags = {
  project: 'alunza'
  environment: 'preproduction'
  release: releaseId
  approvedUntil: approvedUntil
  budgetCurrency: 'CLP'
  budgetClp: string(budgetClp)
}
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: registryName
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: identityName
  location: location
  tags: tags
}
resource probeIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${identityName}-probes'
  location: location
  tags: tags
}
resource pullPermission 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, identity.id, 'AcrPull')
  scope: registry
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}
resource probePullPermission 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, probeIdentity.id, 'AcrPull')
  scope: registry
  properties: {
    principalId: probeIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}
// The registry and probe identities keep their existing, independent scopes.
var useMaterialsIdentity = deployWorkloads && materialsWorkerEnabled && materialsAuthMode == 'managed-identity'
resource materialsIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = if (useMaterialsIdentity) {
  name: '${identityName}-materials'
  location: location
  tags: tags
}
var aiResourceParts = split(empty(aiResourceId) ? resourceId('Microsoft.CognitiveServices/accounts', 'unused') : aiResourceId, '/')
module materialsAiPermission './ai-permission.bicep' = if (useMaterialsIdentity) {
  name: 'materials-ai-permission'
  scope: resourceGroup(aiResourceParts[2], aiResourceParts[4])
  params: {
    accountName: aiResourceParts[8]
    principalId: materialsIdentity!.properties.principalId
  }
}
module aiPermission './ai-permission.bicep' = if (deployWorkloads && deployJob && jobOperation == 'probe:ai' && aiAuthMode == 'managed-identity') {
  name: 'probe-ai-permission'
  scope: resourceGroup(aiResourceParts[2], aiResourceParts[4])
  params: {
    accountName: aiResourceParts[8]
    principalId: probeIdentity.properties.principalId
  }
}
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${environmentName}-logs'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: { dailyQuotaGb: json('0.1') }
  }
}
resource environment 'Microsoft.App/managedEnvironments@2025-07-01' = {
  name: environmentName
  location: location
  tags: tags
  properties: {
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}
resource api 'Microsoft.App/containerApps@2025-07-01' = if (deployWorkloads) {
  name: apiName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: union({ '${identity.id}': {} }, useMaterialsIdentity ? { '${materialsIdentity!.id}': {} } : {})
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      maxInactiveRevisions: 2
      ingress: { external: true, targetPort: 4000, transport: 'http', allowInsecure: false }
      registries: [{ server: registry.properties.loginServer, identity: identity.id }]
      secrets: concat(
        [{ name: 'database-url', value: databaseUrl }, { name: 'database-ca', value: databaseSslCa }],
        materialsWorkerEnabled ? [{ name: 'materials-storage-key', value: materialsStorageKey }] : [],
        materialsWorkerEnabled && materialsAuthMode == 'api-key' ? [{ name: 'materials-ai-key', value: materialsAzureApiKey }] : [],
        practiceRunnerProvider == 'vercel' ? [
          { name: 'vercel-token', value: vercelToken }
          { name: 'sandbox-campaign', value: sandboxCampaign }
        ] : []
      )
    }
    template: {
      revisionSuffix: empty(rolloutId) ? 'r-${take(releaseId, 12)}' : 'r-${take(releaseId, 12)}-${rolloutId}'
      terminationGracePeriodSeconds: 60
      volumes: practiceRunnerProvider == 'vercel' ? [{
        name: 'sandbox-configuration'
        storageType: 'Secret'
        secrets: [{ secretRef: 'sandbox-campaign', path: 'campaign.json' }]
      }] : []
      containers: [{
        name: 'api'
        image: apiImage
        resources: { cpu: json('0.5'), memory: '1Gi' }
        volumeMounts: practiceRunnerProvider == 'vercel' ? [{
          volumeName: 'sandbox-configuration'
          mountPath: '/var/run/alunza-sandbox'
        }] : []
        env: concat([
          { name: 'HOST', value: '0.0.0.0' }
          { name: 'PORT', value: '4000' }
          { name: 'ENVIRONMENT', value: 'preproduction' }
          { name: 'RELEASE_ID', value: releaseId }
          { name: 'APP_ORIGIN', value: webOrigin }
          { name: 'ALLOWED_ORIGINS', value: webOrigin }
          { name: 'SUPABASE_JWKS_URL', value: '${authOrigin}/auth/v1/.well-known/jwks.json' }
          { name: 'SUPABASE_JWT_ISSUER', value: '${authOrigin}/auth/v1' }
          { name: 'SUPABASE_JWT_AUDIENCE', value: 'authenticated' }
          { name: 'DATABASE_URL', secretRef: 'database-url' }
          { name: 'DATABASE_SSL_CA', secretRef: 'database-ca' }
          { name: 'PRACTICE_RUNNER_ENABLED', value: practiceRunnerEnabled ? 'true' : 'false' }
          { name: 'PRACTICE_RUNNER_PROVIDER', value: practiceRunnerProvider }
        ], materialsWorkerEnabled ? concat([
          { name: 'MATERIALS_WORKER_ENABLED', value: 'true' }
          { name: 'SUPABASE_URL', value: authOrigin }
          { name: 'SUPABASE_SECRET_KEY', secretRef: 'materials-storage-key' }
          { name: 'AI_AUTH_MODE', value: materialsAuthMode }
          { name: 'AI_AZURE_BASE_URL', value: '${materialsAzureEndpoint}/openai/v1/' }
          { name: 'AI_EMBEDDING_DEPLOYMENT', value: materialsEmbeddingDeployment }
          { name: 'AI_EMBEDDING_MODEL', value: materialsEmbeddingModel }
          { name: 'AI_EMBEDDING_DIMENSIONS', value: string(materialsEmbeddingDimensions) }
          { name: 'AI_CONFIGURATION_ID', value: materialsConfigurationId }
        ], materialsAuthMode == 'api-key' ? [{ name: 'AI_AZURE_API_KEY', secretRef: 'materials-ai-key' }] : [
          { name: 'AI_MANAGED_IDENTITY_CLIENT_ID', value: materialsIdentity!.properties.clientId }
        ]) : [], practiceRunnerProvider == 'vercel' ? [
          { name: 'VERCEL_TOKEN', secretRef: 'vercel-token' }
          { name: 'SANDBOX_TEAM_ID', value: sandboxTeamId }
          { name: 'SANDBOX_PROJECT_ID', value: sandboxProjectId }
          { name: 'SANDBOX_REGION', value: sandboxRegion }
          { name: 'SANDBOX_IMAGE', value: sandboxImage }
          { name: 'SANDBOX_CAMPAIGN_FILE', value: '/var/run/alunza-sandbox/campaign.json' }
        ] : [])
        probes: [
          { type: 'Startup', httpGet: { path: '/health/live', port: 4000, scheme: 'HTTP' }, periodSeconds: 2, timeoutSeconds: 2, failureThreshold: 30 }
          { type: 'Liveness', httpGet: { path: '/health/live', port: 4000, scheme: 'HTTP' }, periodSeconds: 15, timeoutSeconds: 3, failureThreshold: 3 }
          { type: 'Readiness', httpGet: { path: '/health/ready', port: 4000, scheme: 'HTTP' }, periodSeconds: 10, timeoutSeconds: 5, failureThreshold: 3 }
        ]
      }]
      scale: { minReplicas: materialsWorkerEnabled || practiceRunnerEnabled || sandboxRecoveryEnabled || (practiceRunnerProvider == 'vercel' && !empty(sandboxCampaign)) ? 1 : 0, maxReplicas: 1 }
    }
  }
  dependsOn: [pullPermission, materialsAiPermission]
}
resource job 'Microsoft.App/jobs@2025-07-01' = if (deployWorkloads && deployJob) {
  name: jobName
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${probeIdentity.id}': {} } }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: jobTimeoutSeconds
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: [{ server: registry.properties.loginServer, identity: probeIdentity.id }]
      secrets: concat(
        [{ name: 'probe-manifest', value: jobManifest }],
        jobOperation == 'probe:sandbox' ? [{ name: 'vercel-token', value: vercelToken }] : [],
        jobOperation == 'probe:ai' && aiAuthMode == 'api-key' ? [{ name: 'ai-key', value: aiAzureApiKey }] : []
      )
    }
    template: {
      containers: [{
        name: 'probe'
        image: jobImage
        command: ['node', 'scripts/preprod-job.mjs']
        args: [jobOperation]
        resources: { cpu: json('0.5'), memory: '1Gi' }
        env: concat([{ name: 'PREPROD_MANIFEST_JSON', secretRef: 'probe-manifest' }], jobOperation == 'probe:sandbox' ? [
          { name: 'VERCEL_TOKEN', secretRef: 'vercel-token' }
          { name: 'VERCEL_TEAM_ID', value: sandboxTeamId }
          { name: 'VERCEL_PROJECT_ID', value: sandboxProjectId }
          { name: 'RUNNER_SANDBOX_IMAGE', value: sandboxImage }
          { name: 'RUNNER_SANDBOX_REGION', value: sandboxRegion }
        ] : concat([
          { name: 'AI_AUTH_MODE', value: aiAuthMode }
          { name: 'AI_EMBEDDING_MODEL', value: aiEmbeddingModel }
          { name: 'AI_GENERATION_MODEL', value: aiGenerationModel }
          { name: 'AI_CONFIGURATION_ID', value: aiConfigurationId }
        ], aiAuthMode == 'api-key' ? [{ name: 'AI_AZURE_API_KEY', secretRef: 'ai-key' }] : [
          { name: 'AI_MANAGED_IDENTITY_CLIENT_ID', value: probeIdentity.properties.clientId }
        ]))
      }]
    }
  }
  dependsOn: [probePullPermission, aiPermission]
}

output registryHost string = registry.properties.loginServer
output managedIdentityId string = identity.id
output probeManagedIdentityId string = probeIdentity.id
output environmentId string = environment.id
output apiOrigin string = deployWorkloads ? 'https://${api!.properties.configuration.ingress.fqdn}' : ''
output jobResourceId string = deployWorkloads && deployJob ? job!.id : ''
