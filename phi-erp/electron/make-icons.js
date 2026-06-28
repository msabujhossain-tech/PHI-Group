'use strict';
// Run after: npm install canvas
// Generates all icon sizes needed by Electron + electron-builder
try {
  const { createCanvas } = require('canvas');
  const path = require('path');
  
  const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
  for (const size of sizes) {
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    const r = Math.floor(size * 0.17);
    
    // Rounded background
    ctx.fillStyle = '#1e2a4a';
    ctx.beginPath();
    ctx.moveTo(r,0); ctx.lineTo(size-r,0); ctx.quadraticCurveTo(size,0,size,r);
    ctx.lineTo(size,size-r); ctx.quadraticCurveTo(size,size,size-r,size);
    ctx.lineTo(r,size); ctx.quadraticCurveTo(0,size,0,size-r);
    ctx.lineTo(0,r); ctx.quadraticCurveTo(0,0,r,0); ctx.closePath(); ctx.fill();
    
    // Accent top bar
    ctx.fillStyle = '#2563eb'; ctx.fillRect(0,0,size,Math.max(2,size*0.035));
    
    // Three ledger bars
    const bw=size*0.55, bh=size*0.1, bx=size*0.23;
    ctx.fillStyle='#2563eb'; ctx.globalAlpha=0.95; ctx.fillRect(bx,size*0.3,bw,bh);
    ctx.fillStyle='#3b82f6'; ctx.globalAlpha=0.7;  ctx.fillRect(bx,size*0.45,bw,bh);
    ctx.fillStyle='#60a5fa'; ctx.globalAlpha=0.5;  ctx.fillRect(bx,size*0.6,bw,bh);
    ctx.globalAlpha=1;
    
    // Checkmark on first bar (sizes >= 32)
    if (size >= 32) {
      ctx.strokeStyle='white'; ctx.lineWidth=size*0.04;
      ctx.lineCap='round'; ctx.lineJoin='round';
      ctx.beginPath();
      ctx.moveTo(bx+bw*0.15, size*0.35);
      ctx.lineTo(bx+bw*0.4,  size*0.39);
      ctx.lineTo(bx+bw*0.75, size*0.28);
      ctx.stroke();
    }
    
    // Text label (sizes >= 48)
    if (size >= 48) {
      ctx.fillStyle='rgba(255,255,255,0.9)';
      ctx.font='bold '+Math.floor(size*0.09)+'px Arial,sans-serif';
      ctx.textAlign='center';
      ctx.fillText('PHI ERP', size/2, size*0.84);
    }
    
    const out = path.join(__dirname, 'electron', 'icons', 'icon_'+size+'x'+size+'.png');
    fs.writeFileSync(out, canvas.toBuffer('image/png'));
    console.log('  icon_'+size+'x'+size+'.png');
  }
  fs.copyFileSync(path.join(__dirname,'electron','icons','icon_256x256.png'), path.join(__dirname,'electron','icons','icon.png'));
  console.log('Done.');
} catch(e) {
  if (e.code === 'MODULE_NOT_FOUND') {
    console.log('canvas module not found - icon generation will be skipped');
    console.log('To generate icons: npm install canvas && node electron/make-icons.js');
  } else throw e;
}
