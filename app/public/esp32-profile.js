// 曲线横轴表示时间占比；分界点只调整相邻阶段，始终保持总和百分之百。
export const roundRatio=value=>Math.round((value+Number.EPSILON)*10)/10;
export function completeRatios(values,automatic='decel'){
  if(!['accel','cruise','decel'].includes(automatic))throw Error('未知的自动计算阶段');
  const result={...values},others=['accel','cruise','decel'].filter(k=>k!==automatic);
  result[automatic]=Math.round((100-others.reduce((sum,k)=>sum+Number(values[k]),0))*1e6)/1e6;
  return result;
}
export function handleBounds(values,phase){
  const fixed=phase==='accel'?values.decel:values.accel;
  // 分界点可到达两端；唯一限制是三段合计百分之百。
  return {min:0,max:Math.max(0,100-fixed)};
}
export function dragRatios(values,phase,desired){
  if(!['accel','decel'].includes(phase)||!Number.isFinite(desired))throw Error('无效的曲线分界点');
  const bounds=handleBounds(values,phase);
  if(bounds.max<bounds.min)throw Error('请先填写有效的时间比例');
  const result={...values};result[phase]=roundRatio(Math.min(bounds.max,Math.max(bounds.min,desired)));
  result.cruise=Math.round((100-result.accel-result.decel)*1e6)/1e6;
  return result;
}
