// One original vector mark for every platform. Rasterize at 4x for smooth edges
// without depending on system fonts, a browser or external graphics packages.
const { deflateSync, crc32 } = require('node:zlib')
const u32 = n => { const b=Buffer.alloc(4); b.writeUInt32BE(n); return b }
function chunk(name, data) {
  const block = Buffer.concat([Buffer.from(name), data])
  return Buffer.concat([u32(data.length), block, u32(crc32(block))])
}
function icon(size=512) {
  const width=4*size, scale=width/100
  const pixels=Buffer.alloc(size*(4*size+1))
  const line=new Uint32Array(width)
  const badge=[[4,17],[83,3],[97,15],[90,81],[43,97],[8,84]]
  const face=[[7,19],[82,6],[94,16],[86,77],[43,92],[11,81]]
  const letter=[[28,23],[74,17],[70,34],[45,36],[44,46],[64,44],[61,58],[44,60],[43,78],[26,83]]
  const layers=[
    [badge,0x71e9ff,0x103184],
    [face,0x21c3ff,0x1833ca],
    [[[7,19],[82,6],[11,81]],0x55d8ff,0x1b72fa],
    [[[11,81],[94,16],[86,77],[43,92]],0x1a78ff,0x1329b8],
    [[[43,92],[85,65],[86,77]],0xffed32,0xffd600],
    [letter.map(([x,y])=>[x+3,y+4]),0x14349e,0x071755],
    [letter,0xffffff,0xffffff]
  ]
  for (let j=0;j<width;j++) {
    line.fill(0)
    const y=(j+.5)/scale
    for(const [path,top,bottom] of layers){
      const cuts=[]
      for(let i=0;i<path.length;i++){
        const [x0,y0]=path[i], [x1,y1]=path[(i+1)%path.length]
        if ((y0>y)!==(y1>y)) cuts.push(Math.ceil((x0+(x1-x0)*(y-y0)/(y1-y0))*scale-.5))
      }
      cuts.sort((a,b)=>a-b)
      const channel=shift=>Math.round(((top>>shift)&255)*(1-y/100)+((bottom>>shift)&255)*y/100)
      const color=(channel(16)<<16)|(channel(8)<<8)|channel(0)
      for(let k=0;k<cuts.length;k+=2) line.fill(color,cuts[k],cuts[k+1])
    }
    for(let i=0;i<width;i++){
      const c=line[i]
      if (!c) continue
      const offset=(j>>2)*(4*size+1)+1+4*(i>>2)
      const n=pixels[offset+3]++
      for(let k=0;k<3;k++){
        pixels[offset+k]=Math.round((pixels[offset+k]*n+((c>>(16-8*k))&255))/(n+1))
      }
    }
  }
  for(let j=0;j<size;j++) for(let i=0;i<size;i++){
    const offset=j*(4*size+1)+4+4*i
    pixels[offset]=Math.round(pixels[offset]*255/16)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(size),u32(size),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])
}
module.exports=icon
