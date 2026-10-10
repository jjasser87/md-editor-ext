// NSIS's bundled decoder cannot read the BCJ2/ARM64 filters selected by
// modern 7-Zip. Without this, installation silently omits EXE and DLL files.
// https://github.com/electron-userland/electron-builder/issues/9983
process.env.ELECTRON_BUILDER_7Z_FILTER = 'BCJ';
const { build, Platform, Arch } = await import('electron-builder');
await build({
  config: 'electron-builder.yml',
  targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64, Arch.arm64),
  publish: 'never',
});
