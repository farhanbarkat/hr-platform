// Learn more https://docs.expo.dev/guides/customizing-metro
const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

// Workaround for projects stored inside OneDrive (Files On-Demand) on Windows.
// OneDrive turns synced files into "cloud" reparse points, and Node's
// `readdir({ withFileTypes: true })` reports those as symbolic links. Expo's
// file map then tries to `readlink` them, fails, and Metro reports modules
// such as `expo` or `whatwg-fetch` as missing even though they are on disk.
// `lstat` classifies these placeholders correctly, so re-check with it.
if (process.platform === 'win32' && !fs.Dirent.prototype.__oneDrivePatched) {
  const originalIsSymbolicLink = fs.Dirent.prototype.isSymbolicLink;
  fs.Dirent.prototype.isSymbolicLink = function isSymbolicLink() {
    if (!originalIsSymbolicLink.call(this)) return false;
    const dir = this.parentPath ?? this.path;
    if (!dir) return true;
    try {
      return fs.lstatSync(path.join(dir, this.name)).isSymbolicLink();
    } catch {
      return true;
    }
  };
  const originalIsFile = fs.Dirent.prototype.isFile;
  const originalIsDirectory = fs.Dirent.prototype.isDirectory;
  const realStat = function realStat(dirent) {
    const dir = dirent.parentPath ?? dirent.path;
    if (!dir || !originalIsSymbolicLink.call(dirent)) return null;
    try {
      const st = fs.lstatSync(path.join(dir, dirent.name));
      return st.isSymbolicLink() ? null : st;
    } catch {
      return null;
    }
  };
  fs.Dirent.prototype.isFile = function isFile() {
    const st = realStat(this);
    return st ? st.isFile() : originalIsFile.call(this);
  };
  fs.Dirent.prototype.isDirectory = function isDirectory() {
    const st = realStat(this);
    return st ? st.isDirectory() : originalIsDirectory.call(this);
  };
  fs.Dirent.prototype.__oneDrivePatched = true;
}

module.exports = getDefaultConfig(__dirname);
