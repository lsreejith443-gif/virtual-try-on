// Inverse-map each visible pixel to the original garment. Smoothly vary
// the centerline and width between shoulders and hips. Below the hips,
// keep the skirt's own outline and let its center fall vertically.
export function makeWarp(){
  const surface=document.createElement('canvas');
  const gl=surface.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false});
  if(!gl)return null;
  const program=gl.createProgram();
  function shader(type,source){
    const s=gl.createShader(type);
    gl.shaderSource(s,'#version 300 es\n'+source);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER,`
    void main(){
      vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
      gl_Position=vec4(p,0.,1.);
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    uniform sampler2D cloth;
    uniform vec2 screen, origin, seam, scale, axis, hip;
    uniform float taper, extent;
    out vec4 color;
    void main(){
      vec2 d=vec2(gl_FragCoord.x,screen.y-gl_FragCoord.y)-origin;
      vec2 local=vec2(dot(d,axis),dot(d,vec2(-axis.y,axis.x)));
      float t=clamp(local.y/hip.y,0.,1.);
      float width=mix(1.,taper,smoothstep(.12,1.,t));
      float shift=t*hip.x+max(local.y-hip.y,0.)*axis.y/max(.65,axis.x);
      vec2 source=seam+vec2((local.x-shift)/(scale.x*width),local.y/scale.y);
      vec2 uv=source/vec2(textureSize(cloth,0));
      vec4 texel=texture(cloth,uv);
      if(any(lessThan(uv,vec2(0)))||any(greaterThan(uv,vec2(1))))discard;
      color=texel;
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  const u=Object.fromEntries(['screen','origin','seam','scale','axis','hip','taper'].map(k=>[k,gl.getUniformLocation(program,k)]));
  let last;
  return (ctx,img,p)=>{
    if(gl.isContextLost())return false;
    const {width,height}=ctx.canvas;
    if(surface.width!==width||surface.height!==height){
      surface.width=width;surface.height=height;gl.viewport(0,0,width,height);
    }
    if(img!==last){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(gl.TEXTURE_2D);last=img;
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.screen,width,height);
    for(const key of ['origin','seam','scale','axis','hip'])gl.uniform2fv(u[key],p[key]);
    gl.uniform1f(u.taper,p.taper);
    gl.drawArrays(gl.TRIANGLES,0,3);
    ctx.drawImage(surface,0,0);
    return true;
  };
}
