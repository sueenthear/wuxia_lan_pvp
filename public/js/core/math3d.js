'use strict';

/**
 * 列主序 4x4 矩阵运算、法线矩阵与骨骼层级矩阵栈（零分配友好）
 */

function m4Create() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
function m4Identity(m) {
  m.fill(0);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
function m4Copy(out, a) {
  out.set(a);
  return out;
}
function m4Mul(out, a, b) {
  const a00=a[0],a01=a[1],a02=a[2],a03=a[3];
  const a10=a[4],a11=a[5],a12=a[6],a13=a[7];
  const a20=a[8],a21=a[9],a22=a[10],a23=a[11];
  const a30=a[12],a31=a[13],a32=a[14],a33=a[15];
  let b0, b1, b2, b3;
  b0=b[0]; b1=b[1]; b2=b[2]; b3=b[3];
  out[0]=b0*a00+b1*a10+b2*a20+b3*a30;
  out[1]=b0*a01+b1*a11+b2*a21+b3*a31;
  out[2]=b0*a02+b1*a12+b2*a22+b3*a32;
  out[3]=b0*a03+b1*a13+b2*a23+b3*a33;
  b0=b[4]; b1=b[5]; b2=b[6]; b3=b[7];
  out[4]=b0*a00+b1*a10+b2*a20+b3*a30;
  out[5]=b0*a01+b1*a11+b2*a21+b3*a31;
  out[6]=b0*a02+b1*a12+b2*a22+b3*a32;
  out[7]=b0*a03+b1*a13+b2*a23+b3*a33;
  b0=b[8]; b1=b[9]; b2=b[10]; b3=b[11];
  out[8]=b0*a00+b1*a10+b2*a20+b3*a30;
  out[9]=b0*a01+b1*a11+b2*a21+b3*a31;
  out[10]=b0*a02+b1*a12+b2*a22+b3*a32;
  out[11]=b0*a03+b1*a13+b2*a23+b3*a33;
  b0=b[12]; b1=b[13]; b2=b[14]; b3=b[15];
  out[12]=b0*a00+b1*a10+b2*a20+b3*a30;
  out[13]=b0*a01+b1*a11+b2*a21+b3*a31;
  out[14]=b0*a02+b1*a12+b2*a22+b3*a32;
  out[15]=b0*a03+b1*a13+b2*a23+b3*a33;
  return out;
}
function m4Translate(m, x, y, z) {
  m[12] += m[0]*x + m[4]*y + m[8]*z;
  m[13] += m[1]*x + m[5]*y + m[9]*z;
  m[14] += m[2]*x + m[6]*y + m[10]*z;
  m[15] += m[3]*x + m[7]*y + m[11]*z;
  return m;
}
function m4Scale(m, x, y, z) {
  m[0]*=x; m[1]*=x; m[2]*=x; m[3]*=x;
  m[4]*=y; m[5]*=y; m[6]*=y; m[7]*=y;
  m[8]*=z; m[9]*=z; m[10]*=z; m[11]*=z;
  return m;
}
function m4RotateX(m, rad) {
  const s = Math.sin(rad), c = Math.cos(rad);
  const a10=m[4],a11=m[5],a12=m[6],a13=m[7];
  const a20=m[8],a21=m[9],a22=m[10],a23=m[11];
  m[4]=a10*c+a20*s; m[5]=a11*c+a21*s; m[6]=a12*c+a22*s; m[7]=a13*c+a23*s;
  m[8]=a20*c-a10*s; m[9]=a21*c-a11*s; m[10]=a22*c-a12*s; m[11]=a23*c-a13*s;
  return m;
}
function m4RotateY(m, rad) {
  const s = Math.sin(rad), c = Math.cos(rad);
  const a00=m[0],a01=m[1],a02=m[2],a03=m[3];
  const a20=m[8],a21=m[9],a22=m[10],a23=m[11];
  m[0]=a00*c-a20*s; m[1]=a01*c-a21*s; m[2]=a02*c-a22*s; m[3]=a03*c-a23*s;
  m[8]=a00*s+a20*c; m[9]=a01*s+a21*c; m[10]=a02*s+a22*c; m[11]=a03*s+a23*c;
  return m;
}
function m4RotateZ(m, rad) {
  const s = Math.sin(rad), c = Math.cos(rad);
  const a00=m[0],a01=m[1],a02=m[2],a03=m[3];
  const a10=m[4],a11=m[5],a12=m[6],a13=m[7];
  m[0]=a00*c+a10*s; m[1]=a01*c+a11*s; m[2]=a02*c+a12*s; m[3]=a03*c+a13*s;
  m[4]=a10*c-a00*s; m[5]=a11*c-a01*s; m[6]=a12*c-a02*s; m[7]=a13*c-a03*s;
  return m;
}
function m4Perspective(out, fovY, aspect, near, far) {
  const f = 1.0 / Math.tan(fovY * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = (2 * far * near) * nf;
  return out;
}
function m4LookAt(out, ex, ey, ez, tx, ty, tz, ux, uy, uz) {
  let zx = ex - tx, zy = ey - ty, zz = ez - tz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = uy * zz - uz * zy;
  let xy = uz * zx - ux * zz;
  let xz = ux * zy - uy * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0]=xx; out[1]=yx; out[2]=zx; out[3]=0;
  out[4]=xy; out[5]=yy; out[6]=zy; out[7]=0;
  out[8]=xz; out[9]=yz; out[10]=zz; out[11]=0;
  out[12]=-(xx*ex+xy*ey+xz*ez);
  out[13]=-(yx*ex+yy*ey+yz*ez);
  out[14]=-(zx*ex+zy*ey+zz*ez);
  out[15]=1;
  return out;
}
function m4TransformPoint(m, x, y, z, out) {
  out[0] = m[0]*x + m[4]*y + m[8]*z + m[12];
  out[1] = m[1]*x + m[5]*y + m[9]*z + m[13];
  out[2] = m[2]*x + m[6]*y + m[10]*z + m[14];
  return out;
}
function m3NormalFromM4(out, m) {
  const a00=m[0],a01=m[1],a02=m[2];
  const a10=m[4],a11=m[5],a12=m[6];
  const a20=m[8],a21=m[9],a22=m[10];
  const b01 = a22*a11 - a12*a21;
  const b11 = -a22*a10 + a12*a20;
  const b21 = a21*a10 - a11*a20;
  let det = a00*b01 + a01*b11 + a02*b21;
  if (Math.abs(det) < 1e-6) {
    out[0]=1;out[1]=0;out[2]=0;out[3]=0;out[4]=1;out[5]=0;out[6]=0;out[7]=0;out[8]=1;
    return out;
  }
  det = 1.0 / det;
  out[0] = b01 * det;
  out[1] = b11 * det;
  out[2] = b21 * det;
  out[3] = (-a22*a01 + a02*a21) * det;
  out[4] = (a22*a00 - a02*a20) * det;
  out[5] = (-a21*a00 + a01*a20) * det;
  out[6] = (a12*a01 - a02*a11) * det;
  out[7] = (-a12*a00 + a02*a10) * det;
  out[8] = (a11*a00 - a01*a10) * det;
  return out;
}

// Matrix Stack for hierarchical skeletal rendering
const matStack = [];
let matTop = 0;
for (let i = 0; i < 32; i++) matStack.push(m4Create());
const curMat = () => matStack[matTop];
function pushMat() {
  matTop++;
  m4Copy(matStack[matTop], matStack[matTop - 1]);
  return matStack[matTop];
}
function popMat() {
  matTop--;
}

