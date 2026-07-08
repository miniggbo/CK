function trimTrailingSlash(path) {
  if (!path || path === '/') return '/';
  return path.replace(/\/+$/, '') || '/';
}

export function buildPresetDetailPath(id) {
  const presetId = String(id || '').trim();
  return presetId ? `/presets/${encodeURIComponent(presetId)}` : '/presets';
}

export function parsePresetRoute(pathname = '/presets') {
  const path = trimTrailingSlash(String(pathname || '/presets'));
  const match = path.match(/^\/presets\/(.+)$/);

  if (!match) {
    return {
      basePath: path,
      isDetail: false,
      path,
      presetId: ''
    };
  }

  let presetId = match[1];
  try {
    presetId = decodeURIComponent(presetId);
  } catch {
    presetId = match[1];
  }

  return {
    basePath: '/presets',
    isDetail: true,
    path,
    presetId
  };
}

export function normalizeAppPath(pathname = '/login') {
  const path = trimTrailingSlash(String(pathname || '/login'));
  return parsePresetRoute(path).basePath;
}
