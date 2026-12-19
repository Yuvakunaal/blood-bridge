export function assertPublicAsset(file, text) {
  if (/\blocalhost\b|\b127(?:\.\d{1,3}){3}\b|\b0\.0\.0\.0\b|\[::1\]/i.test(text))
    throw new Error("Local address in " + file);
}
