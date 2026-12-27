// SPDX-License-Identifier: Apache-2.0
// Sample the same neighbourhood along the long axis after a quarter turn.
// Use area contrast against the surrounding floor and paired chair patterns
// outside the rectangle, not only physical size.
export function measurePatch(length,depth,wall,wood,sample){
  let core=0,out=0,warm=0;
  const sides=[[],[]];
  for(let i=0;i<24;i++){
    const x=(i+.5)/24;
    for(let j=0;j<10;j++)core+=sample(x,(j+.5)/10)[0]/240;
    for(let j=0;j<2;j++){
      let bright=0;
      for(let k=0;k<6;k++){
        const [gray,red]=sample(x,j?1+(.08+k*.06)/depth:-(.08+k*.06)/depth);
        if(gray>227)bright++;
        warm+=Number(red>=14)/288;
        out+=gray/288;
      }
      sides[j].push(bright/6);
    }
  }
  const density=sides.map(a=>a.reduce((p,n)=>p+n)/24);
  const regular=sides.map(a=>a.slice(1).reduce((p,n,i)=>p+Math.abs(n-a[i]),0));
  return [length,depth,Math.min(1,wall),+wood,Math.max(0,core-out)/100,warm,
    Math.min(...density),Math.min(...regular)/6];
}

const prototypes={"bed":[[2.02709,1.46916,0.2108,0.81222,0.61496,0.52174,0.10217,0.23849],[0.18679,0.24097,0.11997,0.39053,0.18997,0.25195,0.03393,0.1171]],"table":[[1.88661,0.87262,0.63308,0.18222,0.36157,0.06505,0.46305,0.80623],[0.32809,0.11487,0.22791,0.38603,0.14483,0.14325,0.12632,0.20748]],"sofa":[[2.0452,0.83198,0.20087,0.19556,0.61759,0.12784,0.01462,0.05864],[0.27958,0.10867,0.10032,0.39663,0.19703,0.25958,0.04249,0.15951]],"background":[[1.76047,1.08446,0.20952,0.12222,0.13451,0.05474,0.61312,0.67216],[0.52097,0.32803,0.11713,0.32754,0.08616,0.14706,0.1717,0.16864]]};
// Standardized nearest-centroid classifier. Means and within-class
// deviations are generated from synthetic drawings by scripts/train-vision.mjs.
// The distance and margin are rejection criteria, not probabilities.
export function predictPatch(vector){
  if(!Array.isArray(vector)||vector.length!==8||!vector.every(Number.isFinite))return null;
  const floors=[.28,.23,.24,.45,.32,.28,.22,.29];
  const choices=Object.entries(prototypes).map(([type,[mean,sd]])=>({
    type,distance:vector.reduce((s,v,i)=>s+((v-mean[i])/Math.max(floors[i],sd[i]))**2,0)
  })).sort((a,b)=>a.distance-b.distance);
  const [result,second]=choices;
  if(result.type==="background"||result.distance>10||second.distance-result.distance<1.4||vector[4]<.18)return null;
  return result;
}
