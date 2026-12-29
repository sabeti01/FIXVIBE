import {Miniflare} from 'miniflare'

// Fetch's restricted non-privileged ports. Windows can use low dynamic ranges.
const restricted=new Set([1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,
 6665,6666,6667,6668,6669,6679,6697,10080])

// The OS may assign a port that Fetch rejects. Select the local listener
// before any request or state exists. Never retry a test or a mutation here.
export async function workerFixture(options, Runtime=Miniflare){
 const skipped=[]
 try{
  for(let n=0;n<5;n++){
   const worker=new Runtime(options)
   skipped.push(worker)
   const {port}=await worker.ready
   if(Number(port)>=1024&&!restricted.has(Number(port)))return skipped.pop()
  }
  throw Error('No usable loopback port available for the test worker')
 }finally{
  await Promise.all(skipped.map(worker=>worker.dispose()))
 }
}
