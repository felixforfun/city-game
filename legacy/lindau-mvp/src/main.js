(() => {
  'use strict';

  const canvas = document.getElementById('renderCanvas');
  const loading = document.getElementById('loading');
  const intro = document.getElementById('intro');
  const statusEl = document.getElementById('sceneStatus');
  const distanceEl = document.getElementById('distance');
  const errorPanel = document.getElementById('errorPanel');
  if (!window.BABYLON) { errorPanel.hidden = false; loading.classList.add('done'); return; }

  const B = window.BABYLON;
  const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
  const dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 1.8);
  let engine;
  try {
    engine = new B.Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      powerPreference: 'high-performance',
      doNotHandleContextLost: false,
      disableWebGL2Support: false
    }, true);
  } catch (err) {
    console.error('WebGL initialisation failed', err);
    errorPanel.hidden = false; errorPanel.textContent = 'This browser could not initialise WebGL. Update Safari or try a newer iPad.';
    loading.classList.add('done'); return;
  }
  engine.setHardwareScalingLevel(1 / dpr);
  engine.enableOfflineSupport = false;

  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.73, 0.81, 0.84, 1);
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.00155;
  scene.fogColor = new B.Color3(0.73, 0.81, 0.84);
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.exposure = 1.12;
  scene.imageProcessingConfiguration.contrast = 1.12;
  scene.skipPointerMovePicking = true;
  scene.autoClear = true;
  // Small prefiltered environment map gives the PBR glass, iron and roof materials reflections.
  try {
    scene.environmentTexture = B.CubeTexture.CreateFromPrefilteredData('https://assets.babylonjs.com/environments/environmentSpecular.env', scene);
    scene.environmentIntensity = 0.38;
  } catch (_) { /* Procedural daylight remains the fallback if the environment map is unavailable. */ }

  const camera = new B.FreeCamera('first-person', new B.Vector3(0, 1.68, 105), scene);
  camera.minZ = 0.08;
  camera.maxZ = 360;
  camera.fov = 0.93;
  camera.rotation = new B.Vector3(0, Math.PI, 0);
  camera.inputs.clear();
  scene.activeCamera = camera;

  const hemi = new B.HemisphericLight('sky fill', new B.Vector3(0, 1, 0), scene);
  hemi.intensity = 0.82;
  hemi.diffuse = new B.Color3(0.87, 0.91, 0.94);
  hemi.groundColor = new B.Color3(0.34, 0.31, 0.27);
  const sun = new B.DirectionalLight('late morning sun', new B.Vector3(-0.45, -1, 0.35), scene);
  sun.position = new B.Vector3(42, 75, -38);
  sun.intensity = 2.15;
  sun.diffuse = new B.Color3(1, 0.91, 0.78);
  const shadows = new B.ShadowGenerator(isTouch ? 1024 : 1536, sun);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality = B.ShadowGenerator.QUALITY_MEDIUM;
  shadows.bias = 0.0007;
  shadows.normalBias = 0.025;

  const mats = {};
  const c3 = (hex) => B.Color3.FromHexString(hex);
  function standard(name, hex, rough = 0.9, spec = 0.12) {
    const m = new B.StandardMaterial(name, scene);
    m.diffuseColor = c3(hex);
    m.specularColor = new B.Color3(spec, spec, spec);
    m.specularPower = Math.max(8, (1 - rough) * 90);
    return m;
  }
  function pbr(name, hex, rough = 0.82, metal = 0) {
    const m = new B.PBRMaterial(name, scene);
    m.albedoColor = c3(hex); m.roughness = rough; m.metallic = metal;
    return m;
  }
  const unbatchedBoxes = [];
  function addMesh(mesh, cast = true) {
    mesh.receiveShadows = true;
    if (cast) { mesh.castShadows = true; shadows.addShadowCaster(mesh, true); }
    return mesh;
  }
  function box(name, pos, size, material, parent = null, cast = true) {
    const m = B.MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, scene);
    m.position.set(pos[0], pos[1], pos[2]); m.material = material;
    if (parent) m.parent = parent;
    const result=addMesh(m, cast); if(!cast && !parent) unbatchedBoxes.push(result);
    return result;
  }
  function cylinder(name, pos, diameter, height, material, segments = 12) {
    const m = B.MeshBuilder.CreateCylinder(name, { diameter, height, tessellation: segments }, scene);
    m.position.set(pos[0], pos[1], pos[2]); m.material = material; return addMesh(m, true);
  }
  function seeded(seed) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }

  // Procedural texture maps: one cobble tile and a small set of subtly varied lime-plaster finishes.
  function makeCobbleTexture() {
    const tex = new B.DynamicTexture('hand-laid cobbles', { width: 768, height: 768 }, scene, false);
    const ctx = tex.getContext(); ctx.fillStyle = '#77766f'; ctx.fillRect(0, 0, 768, 768);
    const r = seeded(22418); const rows = 18; const h = 768 / rows;
    for (let y = -1; y < rows + 1; y++) {
      let x = (y % 2) * -22;
      while (x < 790) {
        const w = 34 + r() * 28; const hh = h * (0.63 + r() * 0.22);
        const shade = Math.floor(102 + r() * 55);
        ctx.fillStyle = `rgb(${shade},${shade-2},${shade-8})`;
        ctx.beginPath(); ctx.roundRect(x + 2, y * h + 2 + r() * 3, w - 3, hh, 3); ctx.fill();
        ctx.strokeStyle = 'rgba(32,34,32,.45)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fillRect(x + 5, y * h + 4, w * .55, 1.4);
        x += w;
      }
    }
    tex.update(false); tex.wrapU = tex.wrapV = B.Texture.WRAP_ADDRESSMODE; tex.uScale = 2.4; tex.vScale = 46; return tex;
  }
  function makePlasterTexture(hex, seed) {
    const tex = new B.DynamicTexture('lime plaster ' + seed, { width: 512, height: 512 }, scene, false);
    const ctx = tex.getContext(); ctx.fillStyle = hex; ctx.fillRect(0, 0, 512, 512);
    const r = seeded(seed);
    for (let i = 0; i < 14500; i++) {
      const x = r() * 512, y = r() * 512, s = .3 + r() * 2.4;
      ctx.fillStyle = r() > .5 ? `rgba(255,255,255,${.018 + r()*.035})` : `rgba(71,58,43,${.012 + r()*.025})`;
      ctx.fillRect(x, y, s, s);
    }
    const g = ctx.createLinearGradient(0, 0, 512, 0); g.addColorStop(0, 'rgba(0,0,0,.045)'); g.addColorStop(.35, 'rgba(255,255,255,.025)'); g.addColorStop(1, 'rgba(0,0,0,.035)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512); tex.update(false); return tex;
  }
  function labelTexture(text, bg = '#594638', fg = '#f2e7d4') {
    const tex = new B.DynamicTexture('sign ' + text, { width: 512, height: 112 }, scene, false);
    const ctx = tex.getContext(); ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 112);
    ctx.strokeStyle = 'rgba(226,205,169,.65)'; ctx.lineWidth = 5; ctx.strokeRect(8, 8, 496, 96);
    ctx.fillStyle = fg; ctx.font = 'bold 42px Georgia,serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 256, 57, 470);
    tex.update(false); return tex;
  }

  mats.road = pbr('old town cobblestone', '#77766f', .96); mats.road.albedoTexture = makeCobbleTexture();
  mats.pavement = pbr('limestone paving', '#aaa395', .91);
  mats.curb = pbr('worn granite curb', '#77766c', .86);
  mats.trim = standard('warm limestone trim', '#e4d8c3', .78);
  mats.darkTrim = standard('dark window recess', '#343633', .92);
  mats.glass = pbr('old shop glass', '#8caeb2', .2, .12); mats.glass.alpha = 0.9;
  mats.wood = standard('aged dark timber', '#594333', .86);
  function makeRoofTexture(name, base, seed) {
    const tex = new B.DynamicTexture(name, {width:512,height:512}, scene, false); const ctx=tex.getContext();
    ctx.fillStyle=base;ctx.fillRect(0,0,512,512);const r=seeded(seed);
    for(let row=0;row<30;row++){
      const y=row*18;const offset=row%2?0:15;
      for(let x=-25;x<540;x+=31){const v=Math.floor(r()*22)-11;
        ctx.fillStyle=`rgb(${Math.max(0,118+v)},${Math.max(0,67+v)},${Math.max(0,49+v)})`;
        ctx.fillRect(x+offset+1,y+1,28,15);ctx.strokeStyle='rgba(40,25,20,.55)';ctx.lineWidth=1;ctx.strokeRect(x+offset+1,y+1,28,15);
        ctx.fillStyle='rgba(255,230,205,.08)';ctx.fillRect(x+offset+3,y+2,18,1);
      }
    }tex.update(false);tex.wrapU=tex.wrapV=B.Texture.WRAP_ADDRESSMODE;tex.uScale=2.2;tex.vScale=3.5;return tex;
  }
  mats.roof = pbr('weathered terracotta roof', '#ffffff', .94); mats.roof.albedoTexture=makeRoofTexture('terracotta tile pattern','#7d4b3b',77);
  mats.roofLight = pbr('sun-faded roof tile', '#ffffff', .94); mats.roofLight.albedoTexture=makeRoofTexture('faded terracotta tile pattern','#93614d',103);
  mats.metal = pbr('dark ironwork', '#343a39', .42, .62);
  mats.green = standard('shutter green', '#465b4b', .85);
  mats.leaf = standard('tree foliage', '#49654e', .92);
  mats.leaf2 = standard('tree foliage light', '#718263', .9);
  mats.flower = standard('geranium flowers', '#ad5b59', .82);
  mats.pot = standard('stone planter', '#82766a', .9);
  mats.skin = standard('warm timber door', '#694b37', .82);

  const plasterPalette = ['#d3c4a8','#d7bb8d','#c9826f','#9da99a','#9baeb7','#ded6c6','#c7b1a0','#b9ac92'];
  const plasterMaterials = plasterPalette.map((hex, i) => {
    const m = pbr('historic lime plaster ' + i, '#ffffff', .96);
    m.albedoTexture = makePlasterTexture(hex, 812 + i * 19); m.useAlphaFromAlbedoTexture = false; return m;
  });

  // Sky gradient dome, built locally to avoid downloading heavy HDR imagery to the iPad.
  const skyTex = new B.DynamicTexture('soft alpine sky', { width: 512, height: 256 }, scene, false);
  const skyCtx = skyTex.getContext(); const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0, '#7ca0b8'); skyGrad.addColorStop(.48, '#c6d5db'); skyGrad.addColorStop(1, '#e1dfd4');
  skyCtx.fillStyle = skyGrad; skyCtx.fillRect(0, 0, 512, 256); skyTex.update(false);
  const sky = B.MeshBuilder.CreateSphere('sky dome', { diameter: 700, segments: 24 }, scene);
  sky.infiniteDistance = true; sky.isPickable = false; const skyMaterial = new B.StandardMaterial('sky material', scene);
  skyMaterial.backFaceCulling = false; skyMaterial.disableLighting = true; skyMaterial.emissiveTexture = skyTex; skyMaterial.diffuseColor = new B.Color3(0,0,0); sky.material = skyMaterial;

  // The documented street scale: 230 m long, approximately 15 m mean width, with up to 20 m of public space.
  const STREET_LENGTH = 230, HALF_STREET = 7.5, FRONT_Z_MIN = -115, FRONT_Z_MAX = 115;
  let terrainGrid = null;
  let street = B.MeshBuilder.CreateGround('230 m cobbled promenade', { width: 15, height: 238, subdivisions: 1 }, scene);
  street.position.y = -0.035; street.material = mats.road; street.receiveShadows = true; street.isPickable = false;
  const pavementMeshes=[], curbMeshes=[];
  for (const side of [-1, 1]) {
    const pave = B.MeshBuilder.CreateGround('limestone footway', { width: 1.15, height: 238, subdivisions: 1 }, scene);
    pave.position.set(side * 6.92, 0.015, 0); pave.material = mats.pavement; pave.isPickable = false; pavementMeshes.push(pave);
    const curb = box('low granite kerb', [side * 6.32, .075, 0], [.16, .15, 238], mats.curb, null, false); curb.isPickable = false; curbMeshes.push(curb);
  }

  // Facade construction: real proportions, individual frontage, deep window reveals, gables and tiled roofs.
  function triangleMesh(name, verts, material, parent = null) {
    const mesh = new B.Mesh(name, scene);
    const vd = new B.VertexData(); vd.positions = verts; vd.indices = [0,1,2];
    vd.uvs = [0,0,1,0,.5,1];
    vd.normals = []; B.VertexData.ComputeNormals(vd.positions, vd.indices, vd.normals); vd.applyToMesh(mesh, true);
    mesh.material = material; if (parent) mesh.parent = parent; return addMesh(mesh, true);
  }
  function quadMesh(name, verts, material, parent = null) {
    const mesh = new B.Mesh(name, scene); const vd = new B.VertexData();
    vd.positions = verts; vd.indices = [0,1,2,0,2,3]; vd.uvs=[0,0,0,1,1,1,1,0]; vd.normals = [];
    B.VertexData.ComputeNormals(vd.positions, vd.indices, vd.normals); vd.applyToMesh(mesh, true); mesh.material = material;
    if (parent) mesh.parent = parent; return addMesh(mesh, true);
  }
  function makeWindow(side, z, y, width, height, depth = 0.12, kind = 'upper') {
    const x = side * (HALF_STREET + .065);
    const reveal = box('deep window reveal', [x, y, z], [.17, height + .22, width + .22], mats.darkTrim, null, false);
    const pane = box('old glass pane', [x - side*.095, y, z], [.035, height - .12, width - .14], mats.glass, null, false);
    const frameMat = mats.trim;
    box('window jamb left', [x - side*.14, y, z - width/2], [.20, height + .12, .13], frameMat, null, false);
    box('window jamb right', [x - side*.14, y, z + width/2], [.20, height + .12, .13], frameMat, null, false);
    box('window lintel', [x - side*.14, y + height/2, z], [.22, .13, width + .17], frameMat, null, false);
    box('stone window sill', [x - side*.20, y - height/2, z], [.34, .15, width + .27], frameMat, null, false);
    box('window mullion', [x - side*.17, y, z], [.055, height - .13, .055], frameMat, null, false);
    box('window crossbar', [x - side*.17, y, z], [.055, .055, width - .13], frameMat, null, false);
    if (kind === 'upper' && width > .9) {
      for (const s of [-1,1]) box('painted wooden shutter', [x - side*.19, y, z + s*(width/2 + .12)], [.15, height*.91, .21], mats.green, null, false);
    }
  }
  function makeShopSign(side, z, y, width, text, seed) {
    const signMat = new B.StandardMaterial('shop sign material ' + seed, scene);
    signMat.diffuseTexture = labelTexture(text, seed%2 ? '#4b4033' : '#35433e');
    signMat.emissiveColor = new B.Color3(.04,.035,.025); signMat.specularColor = new B.Color3(.1,.1,.1);
    const x = side * (HALF_STREET - .15);
    const sign = box('hanging shop nameboard', [x, y, z], [.16,.42,Math.min(width*.62,3.8)], signMat, null, false);
    box('sign bracket', [x + side*.15, y+.27, z], [.45,.07,.07], mats.metal, null, false);
  }
  function makeBuilding(side, z, width, depth, floors, seed) {
    const rnd = seeded(seed); const eaves = floors * (3.05 + rnd()*.16); const roofRise = 2.35 + rnd()*1.25;
    const xCenter = side * (HALF_STREET + depth/2); const facadeZ = z;
    const wall = box('historic town house', [xCenter, eaves/2, z], [depth, eaves, width], plasterMaterials[Math.floor(rnd()*plasterMaterials.length)]);
    wall.isPickable = false;
    // Slightly differentiated storey bands and corner stones on the street elevation.
    const faceX = side * (HALF_STREET + .025);
    box('ground floor stone plinth', [side*(HALF_STREET+.03), .55, z], [.18,1.1,width+.06], mats.trim, null, false);
    for (let f=1; f<floors; f++) box('moulded floor course', [faceX, f*3.08, z], [.19,.14,width+.12], mats.trim, null, false);
    for (const edge of [-1,1]) box('facade corner pilaster', [faceX, eaves/2, z + edge*(width/2-.16)], [.22,eaves,.24], mats.trim, null, false);
    // Window rhythm varies by parcel and floor. Shopfronts are wider and darker at street level.
    const cols = Math.max(2, Math.floor(width / (2.65 + rnd()*.35)));
    const spacing = width / cols;
    for (let col=0; col<cols; col++) {
      const wz = z - width/2 + spacing*(col+.5);
      // ground-floor retail display and a timber entrance on alternating bays
      if (col === Math.floor(cols/2) && seed%3 !== 1) {
        const doorW = .95;
        box('recessed shop doorway', [side*(HALF_STREET+.085),1.25,wz], [.21,2.52,doorW], mats.wood, null, false);
        box('door glass', [side*(HALF_STREET-.045),1.55,wz], [.035,1.45,.65], mats.glass, null, false);
        box('shop transom', [side*(HALF_STREET-.13),2.34,wz], [.16,.12,doorW], mats.trim, null, false);
      } else {
        const shopWidth = Math.min(1.95, spacing*.72);
        makeWindow(side,wz,1.55,shopWidth,2.18,.12,'shop');
      }
      for (let floor=1; floor<floors; floor++) {
        const wy = floor*3.08 + .08;
        const winW = Math.min(1.12, spacing*.48);
        makeWindow(side,wz,wy,winW,1.68,.12,'upper');
        if (seed%4===0 && floor===1) {
          box('small wrought iron balcony rail', [side*(HALF_STREET-.48),wy-.38,wz], [.11,.72,winW+1.0], mats.metal, null, false);
          box('balcony stone slab', [side*(HALF_STREET-.35),wy-.86,wz], [.72,.13,winW+1.1], mats.trim, null, false);
        }
      }
    }
    // Upper decorative gable facing the promenade and a steep, restrained tiled roof.
    const gableX = side*(HALF_STREET+.02); const half = width/2;
    triangleMesh('street-facing roof gable', [gableX,eaves,-0+z-half, gableX,eaves,z+half, gableX,eaves+roofRise,z], plasterPalette.length ? plasterMaterials[(seed+2)%plasterMaterials.length] : mats.trim);
    // Two roof planes as quads; ridge runs perpendicular to the street frontage.
    const ridgeX0 = xCenter - depth/2 - .35, ridgeX1 = xCenter + depth/2 + .35;
    quadMesh('terracotta roof plane left', [ridgeX0,eaves+roofRise,z,ridgeX0,eaves,z-half-.35,ridgeX1,eaves,z-half-.35,ridgeX1,eaves+roofRise,z], seed%2?mats.roof:mats.roofLight);
    quadMesh('terracotta roof plane right', [ridgeX0,eaves+roofRise,z,ridgeX1,eaves+roofRise,z,ridgeX1,eaves,z+half+.35,ridgeX0,eaves,z+half+.35], seed%2?mats.roofLight:mats.roof);
    box('roof ridge cap', [(ridgeX0+ridgeX1)/2,eaves+roofRise+.06,z], [depth+.8,.16,.22], mats.roof, null, false);
    // Roof eaves, gutters and two drainpipes.
    for (const end of [-1,1]) {
      box('eaves fascia', [xCenter,eaves,z+end*(half+.18)], [depth+.55,.22,.16], mats.wood, null, false);
      cylinder('rainwater downpipe', [side*(HALF_STREET-.17),eaves*.48,z+end*(half-.25)], .09,eaves,mats.metal,8);
    }
    // A small hoist dormer is characteristic of the old merchant houses.
    if (seed%3===0) {
      const dz = z + (rnd()-.5)*width*.36;
      box('roof hoist dormer cheek', [xCenter,eaves+1.08,dz], [1.05,1.8,1.25], mats.trim, null, false);
      const opening = box('loft loading hatch', [side*(HALF_STREET+.16),eaves+1.28,dz], [.08,.95,.62], mats.wood, null, false);
      cylinder('gable crane post', [side*(HALF_STREET+1.15),eaves+2.25,dz], .12,1.4,mats.wood,8);
      box('crane cross arm', [side*(HALF_STREET+1.32),eaves+2.8,dz], [1.9,.13,.13], mats.wood, null, false);
      cylinder('crane pulley', [side*(HALF_STREET+2.15),eaves+2.5,dz], .32,.14,mats.metal,12).rotation.z=Math.PI/2;
    }
    if (seed%2===0) makeShopSign(side, z, 3.32, width, ['CAFÉ','GALERIE','BUCH & MEHR','MODE'][seed%4],seed);
    return wall;
  }

  const proceduralRoots = [];
  const proceduralMeshes = [];
  const proceduralGroups = [];
  function buildProceduralStreet() {
    const random = seeded(20261222);
    let cursor = -112, idx = 0;
    while (cursor < 112) {
      const width = 10.1 + random()*4.1;
      const gap = .35 + random()*.7;
      const center = cursor + width/2;
      const depth = 9.5 + random()*5.6;
      const floors = 3 + (random() > .48 ? 1 : 0);
      const zOffset = (idx%4===0 ? 1.2 : idx%5===0 ? -1.0 : 0);
      for (const side of [-1,1]) {
        const meshStart = scene.meshes.length;
        // Frontages naturally step in/out a little as historic parcels change depth.
        const extra = (idx%6===0 ? .8 : idx%7===0 ? -.45 : 0);
        const original = makeBuilding(side,center+zOffset,width*(.94+random()*.12),depth*(.93+random()*.14),floors,idx*17+(side>0?5:0));
        proceduralRoots.push(original);
        const madeMeshes = scene.meshes.slice(meshStart);
        proceduralMeshes.push(...madeMeshes);
        proceduralGroups.push({meshes:madeMeshes, x:side*(HALF_STREET+depth/2), z:center+zOffset});
      }
      cursor += width + gap; idx++;
    }
  }
  buildProceduralStreet();

  // Small-scale street life and furnishing kept deliberately sparse for iPad GPU budgets.
  function makeLamp(side,z) {
    const x=side*6.05;
    cylinder('cast iron lamp post',[x,2.45,z],.12,4.9,mats.metal,10);
    box('lamp arm',[x-side*.36,4.7,z],[.9,.1,.1],mats.metal);
    const lantern=box('warm glass lantern',[x-side*.78,4.45,z],[.42,.58,.42],mats.trim);
    const light=new B.PointLight('lamp point light',new B.Vector3(x-side*.78,4.38,z),scene); light.diffuse=new B.Color3(1,.75,.48); light.intensity=.12; light.range=8;
  }
  function makePlanter(x,z) {
    box('granite flower trough',[x,.38,z],[.95,.72,.72],mats.pot);
    const plant=B.MeshBuilder.CreateSphere('small clipped shrub',{diameter:1.05,segments:7},scene);
    plant.position.set(x,.98,z); plant.scaling.y=.72; plant.material=mats.leaf; addMesh(plant,true);
    for(let i=0;i<5;i++){const f=B.MeshBuilder.CreateSphere('geranium bloom',{diameter:.16,segments:5},scene);f.position.set(x+Math.sin(i*1.25)*.35,1.2+Math.cos(i)*.12,z+Math.cos(i*1.25)*.35);f.material=mats.flower;f.isPickable=false;}
  }
  function makeBench(x,z,rot=0) {
    const base=box('wooden bench seat',[x,.55,z],[1.75,.14,.48],mats.wood);base.rotation.y=rot;
    const back=box('wooden bench back',[x,.95,z-.19],[1.75,.75,.12],mats.wood);back.rotation.y=rot;
    for(const sx of [-.68,.68]){const leg=box('bench iron leg',[x+sx,.29,z],[.12,.55,.42],mats.metal);leg.rotation.y=rot;}
  }
  function makeCafeSet(x,z) {
    cylinder('cafe table pedestal',[x,.45,z],.14,.86,mats.metal,10);
    cylinder('cafe table top',[x,.91,z],.95,.12,mats.wood,16);
    for(const a of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
      const cx=x+Math.sin(a)*.95, cz=z+Math.cos(a)*.95;
      const seat=box('bistro chair seat',[cx,.53,cz],[.58,.12,.58],mats.wood);seat.rotation.y=a;
      const back=box('bistro chair back',[cx,.91,cz-Math.cos(a)*.22],[.58,.7,.1],mats.wood);back.rotation.y=a;
    }
  }
  for(let z=-100;z<=100;z+=26){makeLamp(-1,z+4);makeLamp(1,z-8);}
  for(let z=-80;z<=86;z+=37){makePlanter(-5.65,z);makePlanter(5.65,z+15);}
  makeBench(-5.55,-28); makeBench(5.55,48);
  makeCafeSet(-5.35,-65); makeCafeSet(-5.35,-61);
  // Side-alley openings and distant street blocks break the long corridor into a real old-town sequence.
  function alley(side,z,width=3.0) {
    const x=side*(HALF_STREET+3.0);
    const wall=box('receding alley shadow wall',[x,5,z],[6,10,width],plasterMaterials[2],null,false);
    const dark=box('alley darkness',[side*(HALF_STREET+.12),3.7,z],[.1,7.2,width*.84],mats.darkTrim,null,false);
    return [wall,dark];
  }
  alley(-1,-36,3.4); alley(1,18,2.7); alley(-1,76,3.1); alley(1,-91,3.3);

  // Trees and roof silhouettes frame the ends; no invented church landmark is placed in the middle of the street.
  function distantTree(x,z,scale=1) {
    cylinder('tree trunk',[x,2.0,z],.34,4,mats.wood,8);
    const canopy=B.MeshBuilder.CreateSphere('tree canopy',{diameter:5.1,segments:7},scene);
    canopy.position.set(x,5,z); canopy.scaling.set(scale,scale*.9,scale); canopy.material=mats.leaf; addMesh(canopy,true);
  }
  distantTree(-13,-130,.9); distantTree(16,-139,.8); distantTree(23,126,.95); distantTree(-18,137,.85);
  // Beyond the street edges, muted roof masses provide an urban backdrop without stealing the view.
  const backMat=standard('distant stone buildings','#a49a87',.96,.04);
  for(const s of [-1,1]) for(let i=0;i<5;i++) {
    const z=-130+i*62+(i%2)*18; const d=12+(i%3)*3, h=10+(i%4)*2;
    const b=box('distant old town block',[s*(25+d/2),h/2,z],[d,h,24],backMat,null,false); b.isPickable=false;
  }

  // Custom simple-polygon triangulation for imported OSM footprints (no runtime geometry dependency).
  function triangulateRing(points) {
    const pts=points.slice(); if(pts.length>2 && Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<.001) pts.pop();
    if(pts.length<3) return {pts, tris:[]};
    let area=0; for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];area+=a[0]*b[1]-b[0]*a[1];}
    const order=Array.from({length:pts.length},(_,i)=>i); if(area<0) order.reverse();
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const inside=(p,a,b,c)=>{const d1=cross(p,a,b),d2=cross(p,b,c),d3=cross(p,c,a);const neg=d1< -1e-8||d2< -1e-8||d3< -1e-8;const pos=d1>1e-8||d2>1e-8||d3>1e-8;return !(neg&&pos);};
    const tris=[]; let guard=0;
    while(order.length>3 && guard++<pts.length*pts.length){let clipped=false;
      for(let j=0;j<order.length;j++){const ia=order[(j+order.length-1)%order.length],ib=order[j],ic=order[(j+1)%order.length],a=pts[ia],b=pts[ib],c=pts[ic];
        if(cross(a,b,c)<=1e-8) continue; let has=false;
        for(const k of order){if(k===ia||k===ib||k===ic)continue;if(inside(pts[k],a,b,c)){has=true;break;}}
        if(!has){tris.push([ia,ib,ic]);order.splice(j,1);clipped=true;break;}
      }
      if(!clipped) break;
    }
    if(order.length===3) tris.push(order.slice()); return {pts,tris};
  }
  function surfaceUVs(positions, material) {
    // Per-surface UV mapping, computed before surfaces are merged into batched
    // meshes so textures keep their local scale instead of stretching across
    // the whole batch.
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(let i=0;i<positions.length;i+=3){minX=Math.min(minX,positions[i]);maxX=Math.max(maxX,positions[i]);minY=Math.min(minY,positions[i+1]);maxY=Math.max(maxY,positions[i+1]);minZ=Math.min(minZ,positions[i+2]);maxZ=Math.max(maxZ,positions[i+2]);}
    const vertical=(maxY-minY)>.5, uvs=[];
    for(let i=0;i<positions.length;i+=3){const x=positions[i],y=positions[i+1],z=positions[i+2];
      if(material===mats.road || material===mats.roof || material===mats.roofLight){
        uvs.push((x-minX)/Math.max(.01,maxX-minX),(z-minZ)/Math.max(.01,maxZ-minZ));
      } else if(vertical){if(maxX-minX<maxZ-minZ){uvs.push((z-minZ)/3,(y-minY)/3);}else{uvs.push((x-minX)/3,(y-minY)/3);}}
      else uvs.push((x-minX)/3,(z-minZ)/3);
    }
    return uvs;
  }
  function surfaceMesh(name, vertices, indices, material, uvs) {
    const mesh=new B.Mesh(name,scene), vd=new B.VertexData(); vd.positions=vertices; vd.indices=indices; vd.normals=[];
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(let i=0;i<vertices.length;i+=3){minX=Math.min(minX,vertices[i]);maxX=Math.max(maxX,vertices[i]);minY=Math.min(minY,vertices[i+1]);maxY=Math.max(maxY,vertices[i+1]);minZ=Math.min(minZ,vertices[i+2]);maxZ=Math.max(maxZ,vertices[i+2]);}
    vd.uvs=[]; const vertical=(maxY-minY)>.5;
    if(uvs&&uvs.length===vertices.length/3*2){vd.uvs=uvs;}
    else for(let i=0;i<vertices.length;i+=3){const x=vertices[i],y=vertices[i+1],z=vertices[i+2];
      if(material===mats.road || material===mats.roof || material===mats.roofLight){
        vd.uvs.push((x-minX)/Math.max(.01,maxX-minX),(z-minZ)/Math.max(.01,maxZ-minZ));
      } else if(vertical){if(maxX-minX<maxZ-minZ){vd.uvs.push((z-minZ)/3,(y-minY)/3);}else{vd.uvs.push((x-minX)/3,(y-minY)/3);}}
      else vd.uvs.push((x-minX)/3,(z-minZ)/3);
    }
    B.VertexData.ComputeNormals(vd.positions,vd.indices,vd.normals); vd.applyToMesh(mesh,true); mesh.material=material;
    if(material){material.backFaceCulling=false;material.twoSidedLighting=true;}
    return addMesh(mesh,true);
  }
  function addOsmBuilding(feature, i) {
    const ring=feature.coordinates || []; const {pts,tris}=triangulateRing(ring); if(pts.length<3||!tris.length)return;
    // Keep the reconstructed street corridor and immediately adjacent lanes; skip distant blocks from the query rectangle.
    const cx=pts.reduce((a,p)=>a+p[0],0)/pts.length, cz=pts.reduce((a,p)=>a+p[1],0)/pts.length;
    if(Math.abs(cx)>48 || Math.abs(cz)>128) return;
    const edgeXs=pts.map(p=>p[0]), frontageX=cx>=0?Math.min(...edgeXs):Math.max(...edgeXs);
    let height=Number(feature.height)||((Number(feature.levels)||3)*3.15+2.6); height=B.Scalar.Clamp(height,7.2,22);
    const mat=plasterMaterials[i%plasterMaterials.length];
    const baseY=sampleTerrain(cx,cz);
    const topPositions=[],topIndices=[];
    for(const p of pts) topPositions.push(p[0],baseY+height,p[1]);
    for(const t of tris) topIndices.push(t[0],t[2],t[1]);
    surfaceMesh('OSM roof mass '+feature.id,topPositions,topIndices,mats.roofLight);
    for(let j=0;j<pts.length;j++){
      const a=pts[j],b=pts[(j+1)%pts.length];
      const wallPositions=[a[0],baseY,a[1], b[0],baseY,b[1], b[0],baseY+height,b[1], a[0],baseY+height,a[1]];
      surfaceMesh('OSM wall '+feature.id,wallPositions,[0,1,2,0,2,3],mat);
      const dx=b[0]-a[0], dz=b[1]-a[1], len=Math.hypot(dx,dz);
      // Decorate street-facing, nearly longitudinal edges: these usually form the shopfront elevations.
      const mx=(a[0]+b[0])/2;
      if(len>5.5 && Math.abs(dx)<len*.38 && Math.abs(mx-frontageX)<.45){
        const n=Math.max(1,Math.min(5,Math.floor(len/2.7)));
        for(let floor=0;floor<Math.floor(height/3.3);floor++) for(let w=0;w<n;w++){
          const t=(w+.5)/n, wx=a[0]+dx*t, wz=a[1]+dz*t, wy=baseY+1.5+floor*3.05;
          if(1.5+floor*3.05+1.2>height-.3) continue;
          const yaw=-Math.atan2(dz,dx);
          const pane=box('OSM inset window',[wx,wy,wz],[.95,1.45,.13],mats.glass,null,false); pane.rotation.y=yaw;
          const frame=box('OSM window surround',[wx,wy,wz],[1.12,1.64,.18],mats.trim,null,false); frame.rotation.y=yaw;
          const opening=box('OSM dark window recess',[wx,wy,wz],[1.18,1.7,.1],mats.darkTrim,null,false); opening.rotation.y=yaw;
          // Reorder depth by small offsets: frame, glass and recess remain visible at glancing angles.
          frame.position.x += Math.sin(yaw)*.08; frame.position.z += Math.cos(yaw)*.08;
          pane.position.x += Math.sin(yaw)*.15; pane.position.z += Math.cos(yaw)*.15;
          opening.position.x -= Math.sin(yaw)*.02; opening.position.z -= Math.cos(yaw)*.02;
        }
      }
    }
  }
  async function loadJson(path) { try { const r=await fetch(path,{cache:'no-store'}); if(!r.ok)return null; return await r.json(); } catch (_) { return null; } }
  function sampleTerrain(x,z) {
    if(!terrainGrid?.values?.length) return 0;
    const g=terrainGrid.grid, gx=B.Scalar.Clamp((x-g.minX)/g.stepX,0,g.columns-1), gz=B.Scalar.Clamp((z-g.minZ)/g.stepZ,0,g.rows-1);
    const x0=Math.floor(gx),z0=Math.floor(gz),x1=Math.min(g.columns-1,x0+1),z1=Math.min(g.rows-1,z0+1),tx=gx-x0,tz=gz-z0;
    const a=terrainGrid.values[z0][x0],b=terrainGrid.values[z0][x1],c=terrainGrid.values[z1][x0],d=terrainGrid.values[z1][x1];
    return (a*(1-tx)+b*tx)*(1-tz)+(c*(1-tx)+d*tx)*tz;
  }
  function terrainPatch(name,xMin,xMax,zMin,zMax,material) {
    const dx=1,dz=1,nx=Math.max(1,Math.ceil((xMax-xMin)/dx)),nz=Math.max(1,Math.ceil((zMax-zMin)/dz));
    const positions=[],indices=[];
    for(let j=0;j<=nz;j++){const z=zMin+(zMax-zMin)*j/nz;for(let i=0;i<=nx;i++){const x=xMin+(xMax-xMin)*i/nx;positions.push(x,sampleTerrain(x,z),z);}}
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+1,d=(j+1)*(nx+1)+i,c=d+1;indices.push(a,c,b,a,d,c);}
    const m=surfaceMesh(name,positions,indices,material);m.receiveShadows=true;m.isPickable=false;return m;
  }
  async function useTerrain() {
    const data=await loadJson('./assets/terrain-grid.json'); if(!data?.values?.length)return false;
    terrainGrid=data;
    street.dispose(); street=terrainPatch('DGM1 measured cobbled promenade',-7.5,7.5,-119,119,mats.road);
    for(let i=0;i<pavementMeshes.length;i++)pavementMeshes[i].dispose();
    for(let i=0;i<curbMeshes.length;i++)curbMeshes[i].dispose();
    pavementMeshes.length=0;curbMeshes.length=0;
    for(const side of [-1,1]){
      pavementMeshes.push(terrainPatch('DGM1 footway',side<0?-7.5:6.35,side<0?-6.35:7.5,-119,119,mats.pavement));
      const kerb=box('DGM1 low granite kerb',[side*6.32,sampleTerrain(side*6.32,0)+.075,0],[.16,.15,238],mats.curb,null,false);curbMeshes.push(kerb);
    }
    for(const group of proceduralGroups){const lift=sampleTerrain(group.x,group.z);for(const mesh of group.meshes)if(!mesh.isDisposed())mesh.position.y+=lift;}
    statusEl.textContent=`BABYLON · BAVARIAN DGM1 TERRAIN`;
    return true;
  }
  function addLoD2Windows(building) {
    const all=(building.surfaces||[]).flatMap(s=>s.vertices||[]);if(all.length<3)return;
    const centroidX=all.reduce((a,p)=>a+p[0],0)/all.length, side=centroidX>=0?1:-1;
    for(const s of (building.surfaces||[])){
      if(s.type!=='WallSurface'||!s.vertices?.length)continue;
      const xs=s.vertices.map(p=>p[0]),ys=s.vertices.map(p=>p[1]),zs=s.vertices.map(p=>p[2]);
      const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),minZ=Math.min(...zs),maxZ=Math.max(...zs);
      if(maxX-minX>.22||maxZ-minZ<4||Math.abs((minX+maxX)/2)>40)continue;
      const wallX=(minX+maxX)/2;
      // For east/west street-front facades, the closest exterior x-plane faces the promenade.
      if(side>0 && wallX>centroidX-.6)continue;
      if(side<0 && wallX<centroidX+.6)continue;
      const floors=Math.max(1,Math.min(5,Math.floor((maxY-minY)/3.1)));
      const cols=Math.max(1,Math.min(5,Math.floor((maxZ-minZ)/2.6)));
      for(let f=0;f<floors;f++)for(let c=0;c<cols;c++){
        const wy=minY+1.35+f*3.05;if(wy+1.0>maxY-.25)continue;
        const wz=minZ+(c+.5)*(maxZ-minZ)/cols;
        const x=wallX-side*.07;
        box('LoD2 historic window reveal',[x,wy,wz],[.15,1.72,1.22],mats.darkTrim,null,false);
        box('LoD2 glass pane',[x-side*.08,wy,wz],[.05,1.46,.96],mats.glass,null,false);
        for(const zOff of [-.57,.57])box('LoD2 limestone jamb',[x-side*.13,wy,wz+zOff],[.12,1.8,.11],mats.trim,null,false);
        box('LoD2 limestone sill',[x-side*.13,wy-.88,wz],[.26,.13,1.33],mats.trim,null,false);
      }
    }
  }
  async function useLoD2() {
    const data=await loadJson('./assets/lod2-buildings.json'); if(!data?.buildings?.length)return false;
    // Real CityGML replaces the placeholder row; its vertical origin is normalised by the converter.
    for(const mesh of proceduralMeshes) if(!mesh.isDisposed()) mesh.dispose();
    // Batch all surfaces into one mesh per material. Creating one mesh per
    // CityGML surface (~2,400 here) costs thousands of draw calls per frame
    // including the shadow pass and stalls mobile GPUs; the same geometry
    // batched is a handful of draw calls with identical visuals.
    const batches=new Map();
    for(const building of data.buildings){
      for(const s of (building.surfaces||[])){
        if(!s.vertices?.length||!s.indices?.length)continue;
        const positions=[]; for(const p of s.vertices) positions.push(p[0],p[1],p[2]);
        const material=s.type==='RoofSurface'?mats.roofLight:s.type==='GroundSurface'?mats.curb:plasterMaterials[(building.id.length)%plasterMaterials.length];
        let batch=batches.get(material); if(!batch){batch={positions:[],indices:[],uvs:[]};batches.set(material,batch);}
        const uvs=surfaceUVs(positions,material), base=batch.positions.length/3;
        batch.positions.push(...positions);
        for(const idx of s.indices) batch.indices.push(idx+base);
        batch.uvs.push(...uvs);
      }
      addLoD2Windows(building);
    }
    let batchIndex=0;
    for(const [material,batch] of batches){
      surfaceMesh('LoD2 batched surfaces '+(batchIndex++),batch.positions,batch.indices,material,batch.uvs);
    }
    statusEl.textContent=`BABYLON · BAVARIAN LoD2 · ${data.buildings.length} BUILDINGS`;
    return true;
  }
  async function useOsm() {
    const data=await loadJson('./assets/osm-buildings.json'); if(!data?.features?.length)return false;
    // The procedural row is removed only when real mapped footprints are available.
    for(const mesh of proceduralMeshes) if(!mesh.isDisposed()) mesh.dispose();
    data.features.forEach(addOsmBuilding);
    statusEl.textContent=`BABYLON · OSM FOOTPRINTS · ${data.features.length} BUILDINGS`;
    return true;
  }
  function batchSmallBoxes() {
    const buckets=new Map();
    for(const mesh of unbatchedBoxes){
      if(!mesh||mesh.isDisposed()||!mesh.material)continue;
      if(!buckets.has(mesh.material))buckets.set(mesh.material,[]);
      mesh.computeWorldMatrix(true);buckets.get(mesh.material).push(mesh);
    }
    for(const [material,meshes] of buckets){
      if(meshes.length<4)continue;
      try{
        const merged=B.Mesh.MergeMeshes(meshes,true,true,undefined,false,false);
        if(merged){merged.name='batched static architectural details';merged.material=material;merged.isPickable=false;merged.receiveShadows=true;}
      }catch(err){console.warn('Static mesh batching skipped for one material group',err);}
    }
  }
  async function useOsmPlaces() {
    const data=await loadJson('./assets/osm-scene.json'); if(!data)return;
    for(const road of (data.roads||[])){
      const raw=road.coordinates||[]; if(!raw.length)continue;
      const mx=raw.reduce((a,p)=>a+p[0],0)/raw.length,mz=raw.reduce((a,p)=>a+p[1],0)/raw.length;if(Math.abs(mx)>60||Math.abs(mz)>140)continue;
      const pts=raw.map(p=>new B.Vector3(p[0],sampleTerrain(p[0],p[1])+.04,p[1]));
      if(pts.length<2)continue;
      const line=B.MeshBuilder.CreateLines('mapped '+(road.name||'road'),{points:pts},scene); line.color=new B.Color3(.45,.44,.4); line.alpha=.38; line.isPickable=false;
    }
  }

  // The player is a first-person camera: stable, immediate and legible on a tablet.
  let yaw=0, pitch=-.025, stickX=0, stickY=0, runHeld=false, lookPointer=null, lookX=0, lookY=0, dragging=false, mouseX=0, mouseY=0;
  const keys=Object.create(null); let started=false;
  const joystick=document.getElementById('joystick'), knob=document.getElementById('joystickKnob');
  function updateStick(e){const r=joystick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const max=r.width*.34,len=Math.hypot(dx,dy);if(len>max){dx=dx/len*max;dy=dy/len*max;}stickX=dx/max;stickY=dy/max;knob.style.transform=`translate(${dx}px,${dy}px)`;}
  joystick.addEventListener('pointerdown',e=>{if(!started)return;e.preventDefault();joystick.setPointerCapture(e.pointerId);updateStick(e);});
  joystick.addEventListener('pointermove',e=>{if(e.buttons||e.pressure>0){e.preventDefault();updateStick(e);}});
  function releaseStick(){stickX=0;stickY=0;knob.style.transform='translate(0px,0px)';}
  joystick.addEventListener('pointerup',releaseStick); joystick.addEventListener('pointercancel',releaseStick); joystick.addEventListener('lostpointercapture',releaseStick);
  canvas.addEventListener('pointerdown',e=>{
    if(!started)return;
    if(e.pointerType==='touch'){
      if(e.clientX<innerWidth*.42)return;
      lookPointer=e.pointerId;lookX=e.clientX;lookY=e.clientY;canvas.setPointerCapture(e.pointerId);
    } else {dragging=true;mouseX=e.clientX;mouseY=e.clientY;canvas.setPointerCapture(e.pointerId);}
  });
  canvas.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'&&e.pointerId===lookPointer){const dx=e.clientX-lookX,dy=e.clientY-lookY;lookX=e.clientX;lookY=e.clientY;yaw-=dx*.0046;pitch=B.Scalar.Clamp(pitch+dy*.0032,-.55,.34);}
    else if(dragging){const dx=e.clientX-mouseX,dy=e.clientY-mouseY;mouseX=e.clientX;mouseY=e.clientY;yaw-=dx*.0034;pitch=B.Scalar.Clamp(pitch+dy*.0027,-.55,.34);}
  });
  function stopLook(e){if(e.pointerId===lookPointer)lookPointer=null;dragging=false;}
  canvas.addEventListener('pointerup',stopLook);canvas.addEventListener('pointercancel',stopLook);canvas.addEventListener('lostpointercapture',stopLook);
  addEventListener('keydown',e=>{keys[e.code]=true;}); addEventListener('keyup',e=>{keys[e.code]=false;});
  const runButton=document.getElementById('runButton');
  runButton.addEventListener('pointerdown',e=>{e.preventDefault();runHeld=true;runButton.setPointerCapture(e.pointerId);});
  for(const ev of ['pointerup','pointercancel','pointerleave','lostpointercapture'])runButton.addEventListener(ev,()=>runHeld=false);
  document.getElementById('resetButton').addEventListener('click',()=>{camera.position.set(0,1.68,105);yaw=0;pitch=-.025;});
  document.getElementById('enterButton').addEventListener('click',()=>{intro.classList.add('hidden');started=true;});

  let lastTime=performance.now(), frameCount=0, qualityTimer=0; let reduced=false;
  scene.onBeforeRenderObservable.add(()=>{
    const now=performance.now(), dt=Math.min(.05,(now-lastTime)/1000); lastTime=now;
    if(started){
      let f=-stickY,s=stickX;
      if(keys.KeyW||keys.ArrowUp)f+=1;if(keys.KeyS||keys.ArrowDown)f-=1;
      if(keys.KeyD||keys.ArrowRight)s+=1;if(keys.KeyA||keys.ArrowLeft)s-=1;
      f=B.Scalar.Clamp(f,-1,1);s=B.Scalar.Clamp(s,-1,1);
      if(f||s){const fx=Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=Math.sin(yaw);let dx=fx*f+rx*s,dz=fz*f+rz*s;const l=Math.hypot(dx,dz)||1;dx/=l;dz/=l;
        const speed=(runHeld||keys.ShiftLeft||keys.ShiftRight)?7.4:4.15;
        camera.position.x=B.Scalar.Clamp(camera.position.x+dx*speed*dt,-6.55,6.55);
        camera.position.z=B.Scalar.Clamp(camera.position.z+dz*speed*dt,-114.5,114.5);
      }
      // Terrain-following eye height: with DGM1 terrain imported the ground can
      // rise above the fixed 1.68 m spawn height, which would put the camera underground.
      if(terrainGrid?.values?.length)camera.position.y=sampleTerrain(camera.position.x,camera.position.z)+1.68;
      else camera.position.y=1.68;
      camera.rotation.x=pitch;camera.rotation.y=Math.PI+yaw;
      distanceEl.textContent=`${Math.round(115-camera.position.z)} / 230 m`;
    }
    frameCount++;
    if(now-qualityTimer>9000){const fps=engine.getFps();if(isTouch&&fps<28&&!reduced){engine.setHardwareScalingLevel(1.65);reduced=true;statusEl.textContent+=' · PERFORMANCE';}qualityTimer=now;frameCount=0;}
  });

  (async()=>{
    try {
      const hasTerrain=await useTerrain();
      const hasLoD2=await useLoD2();
      const hasOsm=hasLoD2?false:await useOsm();
      await useOsmPlaces();
      if(!hasLoD2&&!hasOsm)statusEl.textContent='BABYLON · PROCEDURAL BUILDINGS'+(hasTerrain?' · DGM1 TERRAIN':'');
      batchSmallBoxes();
      loading.classList.add('done'); setTimeout(()=>loading.remove(),650);
    } catch(err) { console.error(err); loading.classList.add('done'); }
  })();
  engine.runRenderLoop(()=>scene.render());
  addEventListener('resize',()=>engine.resize());
  document.addEventListener('visibilitychange',()=>{if(document.hidden){releaseStick();runHeld=false;}});
  window.addEventListener('contextmenu',e=>e.preventDefault());
  window.__benchInfo=()=>`WebGL ${engine.webGLVersion} · meshes ${scene.getActiveMeshes().length}`;
})();
