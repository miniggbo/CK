export function mergePresetLibraryPreservingDrafts(serverLibrary = [], currentLibrary = []) {
  const currentById = new Map(currentLibrary.map((scheme) => [scheme.id, scheme]));
  const mergedIds = new Set();

  const merged = serverLibrary.map((serverScheme) => {
    mergedIds.add(serverScheme.id);
    const currentScheme = currentById.get(serverScheme.id);
    return currentScheme?.dirty ? currentScheme : serverScheme;
  });

  for (const currentScheme of currentLibrary) {
    if (currentScheme?.dirty && !mergedIds.has(currentScheme.id)) {
      merged.push(currentScheme);
    }
  }

  return merged;
}
