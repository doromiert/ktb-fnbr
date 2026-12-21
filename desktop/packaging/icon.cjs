// One original vector mark for every platform. Rasterize at 4x for smooth edges
// without depending on system fonts, a browser or external graphics packages.
const { deflateSync, crc32 } = require('node:zlib')
const u32 = n => { const b=Buffer.alloc(4); b.writeUInt32BE(n); return b }
function chunk(name, data) {
  const block = Buffer.concat([Buffer.from(name), data])
  return Buffer.concat([u32(data.length), block, u32(crc32(block))])
}
// A 104-unit tile on the 128-unit app icon canvas leaves equal breathing
// room on every edge. Keep the banner and letter in the original 920-unit grid.
const canvas=128, margin=12, tile=canvas-2*margin
const purple=0x5230dc
// The K extends past the pinched banner, leaving a white keyline at both ends.
const banner=[[137,197],[265,197],[265,137],[452,137],[452,197],
  [469,197],[487,137],[689,137],[666,197],[783,197],[768,346],
  [783,693],[676,687],[704,765],[491,746],[457,638],[457,757],
  [265,791],[265,703],[137,722],[151,365]]
const letter=[[293,165],[424,165],[424,390],[508,165],[648,165],
  [537,430],[662,733],[513,720],[446,517],[428,554],[428,733],[293,757]]
function svg() {
  const shape=(path,color)=>`<polygon points="${path.join(' ')}" fill="${color}"/>`
  const fill='#'+purple.toString(16)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">
  <g transform="translate(${margin} ${margin}) scale(${tile/920})">
    <rect width="920" height="920" rx="110" fill="${fill}"/>
    ${shape(banner,'#fff')}
    ${shape(letter,fill)}
  </g>
</svg>
`
}
function icon(size=512) {
  const width=4*size, pad=Math.round(width*margin/canvas), scale=(width-2*pad)/920
  const pixels=Buffer.alloc(size*(4*size+1))
  const line=new Uint32Array(width)
  const layers=[[banner,0xffffff],[letter,purple]]
  for (let j=pad;j<width-pad;j++) {
    const y=(j-pad+.5)/scale
    // Circular corners with transparent pixels outside the tile.
    const dy=Math.max(0,110-Math.min(y,920-y))
    const inset=pad+Math.round((110-Math.sqrt(110**2-dy**2))*scale)
    line.fill(0)
    line.fill(purple,inset,width-inset)
    for(const [path,color] of layers){
      const cuts=[]
      for(let i=0;i<path.length;i++){
        const [x0,y0]=path[i], [x1,y1]=path[(i+1)%path.length]
        if ((y0>y)!==(y1>y)) cuts.push(pad+Math.ceil((x0+(x1-x0)*(y-y0)/(y1-y0))*scale-.5))
      }
      cuts.sort((a,b)=>a-b)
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
module.exports.svg=svg
