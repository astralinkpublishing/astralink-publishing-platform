export function combinedTarget(raw: string | undefined, productionId: string) {
  const config = JSON.parse(raw || '{}');
  if (!config || Object.keys(config).some(key => !['projectId', 'authDomain', 'apiKey', 'firestoreDatabaseId'].includes(key)) ||
      typeof config.projectId !== 'string' || !/^[a-z][a-z0-9-]{4,29}$/.test(config.projectId) ||
      config.projectId === productionId || typeof config.firestoreDatabaseId !== 'string' ||
      !/^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(config.firestoreDatabaseId) ||
      typeof config.apiKey !== 'string' || !config.apiKey ||
      config.authDomain !== config.projectId + '.firebaseapp.com') {
    throw new Error('Combined staging requires an explicit separate Firebase project, auth domain and database.');
  }
  const { projectId, firestoreDatabaseId, apiKey, authDomain } = config;
  return { projectId: String(projectId), firestoreDatabaseId: String(firestoreDatabaseId), apiKey: String(apiKey), authDomain: String(authDomain) };
}
