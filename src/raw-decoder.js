import { LibRaw } from "@colorhythm/libraw-wasm";
self.onmessage = async ({ data: { buffer, wasm, half, cameras } }) => {
  let decoder;
  try {
    await LibRaw.initialize(wasm);
    decoder = new LibRaw();
    await decoder.waitUntilReady();
    decoder.open(buffer);
    decoder.unpack();
    const p = decoder.getIParams(), meta = { camera: [p.normalized_make || p.make, p.normalized_model || p.model].join(" "), black: [0, 1, 2, 3].map((k) => decoder.getBlackLevel(k)), white: decoder.getColorMaximum(), wb: [0, 1, 2, 3].map((k) => decoder.getCamMul(k)), matrix: Array.from({ length: 3 }, (_, i) => Array.from({ length: 4 }, (_2, j) => decoder.getRgbCam(i, j))), version: LibRaw.version() };
    const names = [p.normalized_make, p.make].flatMap((m) => [p.normalized_model, p.model].map((n) => {
      const a = (m || "").toLowerCase(), b = (n || "").toLowerCase();
      return (b.startsWith(a) ? b : a + b).replace(/[^a-z0-9]/g, "");
    }));
    const cameraKey = names.find((k) => cameras?.[k]);
    const fit = cameraKey && decoder.getColors() === 3 ? cameras[cameraKey] : null;
    decoder.setOutputColor(fit ? 0 : 5);
    if (fit) {
      for (let k = 0; k < 4; k++) decoder.setUserMul(k, fit.gains[k === 3 ? 1 : k]);
    }
    decoder.setOutputBps(16);
    decoder.setGamma(0, 1);
    decoder.setGamma(1, 1);
    decoder.setNoAutoBright(1);
    decoder.setUseCameraWb(fit ? 0 : 1);
    decoder.setHalfSize(half ? 1 : 0);
    decoder.setDemosaic(3);
    decoder.setHighlight(0);
    decoder.dcrawProcess();
    const im = decoder.dcrawMakeMemImage();
    if (im.bits !== 16 || im.colors !== 3 || im.data.length !== im.width * im.height * 6) throw Error("LibRaw did not return 16-bit XYZ");
    const pixels = new Uint16Array(im.data.buffer.slice(im.data.byteOffset, im.data.byteOffset + im.data.byteLength));
    self.postMessage({ width: im.width, height: im.height, pixels, meta, native: !!fit, cameraKey: fit ? cameraKey : null }, [pixels.buffer]);
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  } finally {
    decoder?.dispose();
  }
};
