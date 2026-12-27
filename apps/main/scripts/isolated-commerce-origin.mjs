const port=process.env.ASTRALINK_ISOLATED_COMMERCE_PORT??'9001';
if(!/^\d{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535)throw Error('Invalid isolated commerce port.');

export const commercePort=port;
export const commerceOrigin='http://127.0.0.1:'+port;
