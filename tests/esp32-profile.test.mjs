import test from 'node:test';import assert from 'node:assert/strict';
import {completeRatios,dragRatios} from '../app/public/esp32-profile.js';import {motionSettings} from '../app/src/esp32.mjs';
test('任意选择一个自动计算阶段，另外两项决定剩余值且保留小数',()=>{
 for(const phase of ['accel','cruise','decel']){const result=completeRatios({accel:40,cruise:20,decel:40},phase);assert.deepEqual(result,{accel:40,cruise:20,decel:40});}
 assert.equal(completeRatios({accel:35.3,cruise:21.2,decel:0}).decel,43.5);
 assert.equal(completeRatios({accel:33.33,cruise:20,decel:0}).decel,46.67);
 assert.equal(completeRatios({accel:60,cruise:60,decel:0}).decel,-20);
});
test('拖动两个分界点始终保持百分之百，可到0和100且不会跨越另一个分界点',()=>{
 let cases=0;
 for(let accel=0;accel<=100;accel+=5)for(let decel=0;decel<=100;decel+=5){const cruise=100-accel-decel;try{motionSettings({rpm:100,accelPercent:accel,cruisePercent:cruise,decelPercent:decel});}catch{continue;}
  for(const phase of ['accel','decel'])for(const desired of [-100,0,5,10.1,35.7,50,80,100,1000]){const result=dragRatios({accel,cruise,decel},phase,desired);assert(Math.abs(result.accel+result.cruise+result.decel-100)<1e-6);assert.doesNotThrow(()=>motionSettings({rpm:100,accelPercent:result.accel,cruisePercent:result.cruise,decelPercent:result.decel}));cases++;}
 }assert(cases>1000);
});

test('曲线分界点支持纯加速、纯匀速及纯减速',()=>{
 assert.deepEqual(dragRatios({accel:40,cruise:60,decel:0},'accel',100),{accel:100,cruise:0,decel:0});
 assert.deepEqual(dragRatios({accel:0,cruise:60,decel:40},'decel',100),{accel:0,cruise:0,decel:100});
 assert.deepEqual(dragRatios({accel:0,cruise:60,decel:40},'decel',0),{accel:0,cruise:100,decel:0});
});
