/* SPDX-License-Identifier: GPL-3.0-or-later
 *
 * FilmLab 16-bit TIFF output. Classic TIFF 6.0, little endian, uncompressed
 * chunky 16-bit RGB. Samples are copied verbatim from the rendering pipeline;
 * the encoder never reads an 8-bit canvas or quantises an 8-bit PNG.
 */
(function (root) {
  'use strict';
  const DEFAULT_LIMIT = 512 * 1024 * 1024;
  const UINT32_MAX = 0xffffffff;
  const STRIP_TARGET = 1024 * 1024;
  const D50 = [0.9642, 1, 0.8249];
  // IEC 61966-2-1 sRGB primaries chromatically adapted from D65 to D50.
  // These tristimulus columns identify the encoded RGB samples in ICC PCS.
  // The constants and transfer function are mathematical, not copied profiles.
  const PRIMARIES = [
    [0.4360747, 0.2225045, 0.0139322],
    [0.3850649, 0.7168786, 0.0971045],
    [0.1430804, 0.0606169, 0.7141733]
  ];
  const isLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
  const profileCache = new Map();
  const align4 = x => Math.ceil(x / 4) * 4;
  function ascii(text) {
    // All generated metadata is deliberately restricted to ASCII.
    const str = String(text).replace(/[^\x20-\x7e]/g, ' ');
    const out = new Uint8Array(str.length + 1);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i);
    return out;
  }
  function signature(out, offset, str) {
    for (let j = 0; j < 4; j++) out[offset+j] = str.charCodeAt(j);
  }
  function view(out) { return new DataView(out.buffer, out.byteOffset, out.byteLength); }
  function fixed(dv, offset, n) { dv.setInt32(offset, Math.round(n * 65536), false); }
  function xyzTag(xyz) {
    const a = new Uint8Array(20), dv = view(a);
    signature(a, 0, 'XYZ ');
    xyz.forEach((v, i) => fixed(dv, 8 + 4*i, v));
    return a;
  }
  function descriptionTag(str) {
    const text = ascii(str);
    // ICC v2 textDescriptionType: ASCII string, empty Unicode and Mac strings.
    const a = new Uint8Array(12 + text.length + 8 + 2 + 1 + 67);
    signature(a, 0, 'desc');
    view(a).setUint32(8, text.length, false);
    a.set(text, 12);
    return a;
  }
  function copyrightTag(str) {
    const text = ascii(str), a = new Uint8Array(8 + text.length);
    signature(a, 0, 'text'); a.set(text, 8); return a;
  }
  function trcTag(linear) {
    // Identity ICC curve for a linear-sRGB variant. For display-referred sRGB,
    // a dense 16-bit curve samples the standard inverse sRGB OETF.
    const n = linear ? 0 : 4096, a = new Uint8Array(12 + 2*n), dv = view(a);
    signature(a, 0, 'curv');
    dv.setUint32(8, n, false);
    for (let i = 0; i < n; i++) {
      const x = i / (n-1);
      const y = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      dv.setUint16(12 + 2*i, Math.round(65535*y), false);
    }
    return a;
  }
  function makeICC(colorSpace) {
    if (profileCache.has(colorSpace)) return profileCache.get(colorSpace);
    const linear = colorSpace === 'linear-srgb';
    const curve = trcTag(linear), white = xyzTag(D50);
    const tags = [
      ['desc',descriptionTag(linear ? 'FilmLab linear sRGB D65' : 'FilmLab sRGB IEC 61966-2-1')],
      ['cprt',copyrightTag('FilmLab generated matrix-shaper profile; mathematical sRGB primaries and transfer function.')],
      ['wtpt',white],
      ['rXYZ',xyzTag(PRIMARIES[0])], ['gXYZ',xyzTag(PRIMARIES[1])], ['bXYZ',xyzTag(PRIMARIES[2])],
      ['rTRC',curve], ['gTRC',curve], ['bTRC',curve]
    ];
    let next = align4(132 + tags.length*12);
    const offsets = new Map();
    for (const [,bytes] of tags) {
      if (!offsets.has(bytes)) { offsets.set(bytes,next); next = align4(next + bytes.length); }
    }
    const a = new Uint8Array(next), dv = view(a);
    dv.setUint32(0,a.length,false);
    dv.setUint32(8,0x02100000,false); // v2.1 matrix-shaper profile
    signature(a,12,'mntr'); signature(a,16,'RGB '); signature(a,20,'XYZ ');
    // Deterministic, valid creation date; ICC profile is generated from constants.
    [2026,1,1,0,0,0].forEach((v,i)=>dv.setUint16(24+2*i,v,false));
    signature(a,36,'acsp');
    dv.setUint32(64,1,false); // relative colorimetric
    D50.forEach((v,i)=>fixed(dv,68+4*i,v));
    signature(a,80,'FLAB');
    dv.setUint32(128,tags.length,false);
    tags.forEach(([name,bytes],i)=>{
      const p=132+12*i; signature(a,p,name);
      dv.setUint32(p+4,offsets.get(bytes),false); dv.setUint32(p+8,bytes.length,false);
    });
    for (const [bytes,p] of offsets) a.set(bytes,p);
    profileCache.set(colorSpace,a);
    return a;
  }
  function short(...vals) {
    const a=new Uint8Array(vals.length*2), dv=view(a);
    vals.forEach((v,i)=>dv.setUint16(i*2,v,true)); return a;
  }
  function long(...vals) {
    const a=new Uint8Array(vals.length*4), dv=view(a);
    vals.forEach((v,i)=>dv.setUint32(i*4,v,true)); return a;
  }
  function rational(num,den) { return long(num,den); }

  /**
   * Encode interleaved unsigned 16-bit RGB. Pixel order is top-left to
   * bottom-right as rendered. The caller owns the OETF: colorSpace "srgb"
   * describes already encoded display sRGB, "linear-srgb" describes linear
   * sRGB values. Neither option modifies the input samples.
   * @param {number} width Image width in pixels.
   * @param {number} height Image height in pixels.
   * @param {Uint16Array} pixels Interleaved RGB samples (not RGBA).
   * @param {object} options dpi, colorSpace, maxBytes (hard-capped below 4 GiB).
   * @returns {Uint8Array} complete TIFF file.
   */
  function encodeRGB16(width,height,pixels,options={}) {
    if (!Number.isSafeInteger(width) || width<1 || width>UINT32_MAX ||
        !Number.isSafeInteger(height) || height<1 || height>UINT32_MAX) {
      throw new RangeError('TIFF dimensions must be positive 32-bit integers');
    }
    const count=width*height*3;
    const maxBytes=options.maxBytes ?? DEFAULT_LIMIT;
    if (!Number.isSafeInteger(maxBytes) || maxBytes<1 || maxBytes>UINT32_MAX) {
      throw new RangeError('Invalid TIFF memory limit');
    }
    if (!Number.isSafeInteger(count) || count>Math.floor(maxBytes/2)) {
      throw new RangeError('TIFF export exceeds the memory limit');
    }
    if (!ArrayBuffer.isView(pixels) ||
        Object.prototype.toString.call(pixels)!=='[object Uint16Array]' ||
        pixels.length!==count) throw new TypeError('Expected width*height*3 interleaved Uint16Array RGB samples');
    const dpi=options.dpi ?? 300;
    if (!Number.isFinite(dpi) || dpi<1 || dpi>65535) throw new RangeError('TIFF DPI must be between 1 and 65535');
    const colorSpace=options.colorSpace ?? 'srgb';
    if (colorSpace!=='srgb' && colorSpace!=='linear-srgb') throw new TypeError('Unsupported TIFF color space');
    const icc=makeICC(colorSpace);
    const rowBytes=width*6, rowsPerStrip=Math.min(height,Math.max(1,Math.floor(STRIP_TARGET/rowBytes)));
    const strips=Math.ceil(height/rowsPerStrip);
    // A pathological ultra-tall image may need more metadata than pixel bytes.
    if (strips*8>maxBytes || strips*8+count*2>maxBytes) {
      throw new RangeError('TIFF strip table exceeds the memory limit');
    }
    const stripOffsets=new Uint8Array(strips*4), stripCounts=new Uint8Array(strips*4);
    const offsetsDV=view(stripOffsets), countsDV=view(stripCounts);
    for (let i=0;i<strips;i++) {
      countsDV.setUint32(i*4,Math.min(rowsPerStrip,height-i*rowsPerStrip)*rowBytes,true);
    }
    const dpiDen=1000,dpiNum=Math.round(dpi*dpiDen);
    // TIFF tag IDs are sorted ascending for baseline compatibility.
    const tags=[
      [256,4,1,long(width)], [257,4,1,long(height)],
      [258,3,3,short(16,16,16)], [259,3,1,short(1)],
      [262,3,1,short(2)],
      [270,2,null,ascii(colorSpace==='srgb' ? 'FilmLab 16-bit display-referred sRGB' : 'FilmLab 16-bit linear sRGB')],
      [273,4,strips,stripOffsets], [274,3,1,short(1)],
      [277,3,1,short(3)], [278,4,1,long(rowsPerStrip)], [279,4,strips,stripCounts],
      [282,5,1,rational(dpiNum,dpiDen)], [283,5,1,rational(dpiNum,dpiDen)],
      [284,3,1,short(1)], [296,3,1,short(2)],
      [305,2,null,ascii('FilmLab Darkroom')], [339,3,3,short(1,1,1)],
      [34675,7,icc.length,icc]
    ];
    // Metadata resides before image payload. IFD + each long value is aligned
    // to 4 bytes. Offsets in Classic TIFF are 32-bit, never BigTIFF.
    let next=align4(8+2+12*tags.length+4);
    const metaOffsets=new Map();
    for (const [tag,, ,bytes] of tags) {
      if (bytes.length>4) { metaOffsets.set(tag,next);next=align4(next+bytes.length); }
    }
    const pixelOffset=next, totalBytes=pixelOffset+count*2;
    if (!Number.isSafeInteger(totalBytes) || totalBytes>maxBytes || totalBytes>UINT32_MAX) {
      throw new RangeError('TIFF file exceeds the memory limit or Classic TIFF offset capacity');
    }
    let stripOffset=pixelOffset;
    for (let i=0;i<strips;i++) {
      offsetsDV.setUint32(i*4,stripOffset,true);
      stripOffset+=countsDV.getUint32(i*4,true);
    }
    const out=new Uint8Array(totalBytes), dv=view(out);
    out[0]=0x49;out[1]=0x49;dv.setUint16(2,42,true);dv.setUint32(4,8,true);
    dv.setUint16(8,tags.length,true);
    tags.forEach(([tag,type,n,bytes],i)=>{
      const p=10+i*12;
      dv.setUint16(p,tag,true);dv.setUint16(p+2,type,true);
      dv.setUint32(p+4,n ?? bytes.length,true);
      if (bytes.length<=4) out.set(bytes,p+8);
      else { const offset=metaOffsets.get(tag);dv.setUint32(p+8,offset,true);out.set(bytes,offset); }
    });
    // Next IFD is zero from the zero-initialized array. No implicit alpha or
    // extra samples. Byte-copy on normal little-endian browsers, preserve order
    // even if input is a Uint16Array subarray or the host is big endian.
    if (isLittleEndian) out.set(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),pixelOffset);
    else for(let i=0;i<count;i++) dv.setUint16(pixelOffset+i*2,pixels[i],true);
    return out;
  }
  function blobRGB16(width,height,pixels,options) {
    return new Blob([encodeRGB16(width,height,pixels,options)],{type:'image/tiff'});
  }
  const api=Object.freeze({encodeRGB16,blobRGB16});
  root.FilmLabTIFF=api;
  if (typeof module!=='undefined' && module.exports) module.exports=api;
})(typeof globalThis==='object'?globalThis:this);
