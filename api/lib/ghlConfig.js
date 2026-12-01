// api/lib/ghlConfig.js
export function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );
}

export function getGhlConfig() {
  const token =
    process.env.GHL_TOKEN ||
    process.env.VITE_GHL_TOKEN ||
    process.env.GHL_API_KEY ||
    process.env.GHL_KEY ||
    process.env.GOHIGHLEVEL_TOKEN ||
    '';
  const locationId =
    process.env.GHL_LOCATION_ID ||
    process.env.VITE_GHL_LOCATION_ID ||
    process.env.LOCATION_ID ||
    process.env.GHL_LOCATION ||
    '';
  const version = process.env.GHL_VERSION || process.env.VITE_GHL_VERSION || '2021-07-28';
  const isV1 = !token.startsWith('pit-');
  return { token, locationId, version, isV1 };
}
