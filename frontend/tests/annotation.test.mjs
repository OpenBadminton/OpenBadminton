import test from 'node:test'
import assert from 'node:assert/strict'
import { exportMarkers, importMarkers } from '../src/lib/annotationFile.ts'
import { initialService, merge, moveShot, serveAt, split } from '../src/lib/reviewActions.ts'
import { points, importNotes } from '../src/lib/myReview.ts'
const id='3050cf49-a819-49ed-854e-0600f828229b'
const entry={owner:'not-public',archive:'local-id',key:'a'.repeat(64),duration:400,notes:[{id,at:7,text:'private'}],markers:[{id,at:230,kind:'bookmark',source:'manual'}]}
const json=exportMarkers(entry)
test('exchange is intentionally limited to timestamped bookmarks',()=>{
 const file=JSON.parse(json)
 assert.deepEqual(file,{format:'ob-annotations-1',recording:entry.key,timebase:'seconds',markers:[{id,at:230,kind:'bookmark'}]})
 const empty={...entry,markers:[],archive:'other'}
 const {markers,added}=importMarkers(empty,json)
 assert.equal(added,1);assert.equal(markers[0].source,'imported')
 assert.equal(importMarkers({...empty,markers},json).added,0)
 assert.equal(importMarkers({...empty,markers:[{...markers[0],at:231}]},json).conflicts,1)
 assert.deepEqual(importMarkers({...empty,removedMarkers:[id]},json).markers,[])
 assert.equal(importNotes(entry,JSON.stringify({format:'ob-notes-1',recording:entry.key,notes:[]}))[0].text,'private')
})
test('different file, unsupported type or invalid time is rejected as a whole',()=>{
 const file=JSON.parse(json)
 for (const override of [{timebase:'ms'},{format:'ob-annotations-2'},{recording:'b'.repeat(64)},...[-1,400,401,null,'230'].map(at=>({markers:[...file.markers,{id,kind:'bookmark',at}]})),{markers:[{id,kind:'hit',at:230}]}]) {
  assert.throws(()=>importMarkers(entry,JSON.stringify({...file,...override})))
 }
 assert.equal(entry.markers[0].at,230)
})
test('split at contact attaches it once; merge and move preserve a manual label; undo restores original',()=>{
 const p={id:'r',start:1,end:10,peak:5,shots:[2,5,9],manualShots:[5,9],winner:'A',shotLabels:{'5.000':'A1'}}
 const ch=split(p,5,'s');const [a,b]=points([p],[ch]);assert.deepEqual(a.shots,[2]);assert.deepEqual(b.shots,[5,9]);assert.equal(a.winner,undefined)
 const merged=merge(a,b);const result=points([p],[ch,merged]);assert.equal(result.length,1);assert.deepEqual(result[0].shots,p.shots)
 assert.equal(moveShot(result[0],5,6).shotLabels['6.000'],'A1');assert.throws(()=>moveShot(p,5,9))
 assert.deepEqual(moveShot(result[0],undefined,2).manualShots,[5,9,2]);assert.throws(()=>moveShot(p,5,10))
 assert.equal(points([p],[])[0].winner,'A')
})
test('service is replayed from confirmed winners, never across a gap',()=>{
 const list=['A','B','B','A'].map(winner=>({winner}))
 assert.deepEqual(serveAt(list,1,initialService),{score:{A:1,B:0},left:true,server:'A1',receiver:'B2'})
 assert.deepEqual(serveAt(list,4,initialService),{score:{A:2,B:2},left:false,server:'A2',receiver:'B2'})
 list[1]={};assert.equal(serveAt(list,3,initialService),null)
})
