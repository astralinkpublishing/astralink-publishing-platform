export type SignatureAppearance={format:'mono_bitmap_v1';data:string};

/** Decode only an explicitly selected/drawn local PNG/JPEG; send a small monochrome raster,
 *  never the original file, metadata, SVG or arbitrary executable image contents. */
export async function normalizeSignatureAppearance(dataUrl:string):Promise<SignatureAppearance|null>{
  if(!dataUrl)return null;
  if(dataUrl.length>120000||!/^data:image\/(?:png|jpeg|jpg);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl))
    throw new Error('Choose a valid PNG or JPEG signature image.');
  const image=new Image();
  image.src=dataUrl;
  await image.decode();
  if(image.naturalWidth<1||image.naturalHeight<1||image.naturalWidth>4096||image.naturalHeight>4096)
    throw new Error('Signature image dimensions must be between 1 and 4096 pixels.');
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=96;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Signature image processing is unavailable.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,320,96);
  const scale=Math.min(312/image.naturalWidth,88/image.naturalHeight);
  const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
  ctx.drawImage(image,(320-w)/2,(96-h)/2,w,h);
  const rgba=ctx.getImageData(0,0,320,96).data;
  const bytes=new Uint8Array(3840);
  let ink=0;
  for(let i=0;i<320*96;i++){
    const offset=i*4;
    if(rgba[offset]*.299+rgba[offset+1]*.587+rgba[offset+2]*.114<170){bytes[i>>3]|=128>>(i&7);ink++;}
  }
  if(ink<16||ink>16000)throw new Error('Draw or upload a clear dark signature on a light background.');
  return {format:'mono_bitmap_v1',data:btoa(String.fromCharCode(...bytes))};
}
