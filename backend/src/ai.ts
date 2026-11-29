import { z } from "zod";
import type { Actor, AuthEnv } from "./auth";

export interface Env extends AuthEnv {
  AI_ENABLED?: string;
  WISPRFLOW_API_KEY?: string;
}
export function aiEnabled(env: Env) {
  return env.AI_ENABLED === "true" && Boolean(env.WISPRFLOW_API_KEY?.trim());
}
const transcriptSchema = z.string().trim().min(1).max(4000);
type MenuRow = {id: string; name: string; modifiers: string[]};
const failure = (error: string, status: number) => Response.json({error}, {status});

const extraction = z.strictObject({lines:z.array(z.strictObject({
  phrase:z.string().min(1).max(500),menuItemId:z.string().max(120).nullable(),
  quantity:z.number().int().min(1).max(50),modifications:z.array(z.string().max(120)).max(1)
})).max(40)});

export function validateDraft(transcript:string,raw:unknown,menu:MenuRow[]) {
  const result=extraction.parse(raw);
  const items=[];
  const unmatched:string[]=[];
  let cursor=0;
  for(const line of result.lines){
    const start=transcript.indexOf(line.phrase,cursor);
    if(start<0)throw Error("Unverifiable phrase");
    const gap=transcript.slice(cursor,start).trim();
    if(/[\p{L}\p{N}]/u.test(gap))unmatched.push(gap);
    cursor=start+line.phrase.length;
    const match=menu.find(item=>item.id===line.menuItemId);
    if(match&&line.modifications.every(mod=>match.modifiers.includes(mod)))items.push({menuItemId:match.id,quantity:line.quantity,modifications:line.modifications});
    else unmatched.push(line.phrase);
  }
  const tail=transcript.slice(cursor).trim();
  if(/[\p{L}\p{N}]/u.test(tail))unmatched.push(tail);
  return {items,unmatched};
}

function transcriptFromResponse(value: unknown): string | null {
  const schema = z.object({
    transcript:z.string().optional(), text:z.string().optional(), transcription:z.string().optional(),
    result:z.object({text:z.string().optional(),transcript:z.string().optional()}).optional(),
    message:z.object({body:z.object({text:z.string().optional()}).optional()}).optional()
  }).passthrough();
  const parsed=schema.safeParse(value);
  if(!parsed.success)return null;
  const result=parsed.data;
  return result.transcript ?? result.text ?? result.transcription ?? result.result?.transcript ??
    result.result?.text ?? result.message?.body?.text ?? null;
}

export async function transcribeWithWispr(env: Env, audio: Uint8Array, language: string[]) {
  let binary="";
  for(let i=0;i<audio.length;i+=8192) binary+=String.fromCharCode(...audio.subarray(i,i+8192));
  const response=await fetch("https://platform-api.wisprflow.ai/api/v1/dash/api",{
    method:"POST",signal:AbortSignal.timeout(25000),
    headers:{authorization:"Bearer "+env.WISPRFLOW_API_KEY,"content-type":"application/json"},
    body:JSON.stringify({audio:btoa(binary),language,context:{app:{type:"other"},dictionary_context:[],textbox_contents:{before_text:"",selected_text:"",after_text:""}}})
  });
  if(!response.ok)throw Error("Wispr transcription failed");
  const transcript=transcriptSchema.safeParse(transcriptFromResponse(await response.json()));
  if(!transcript.success)throw Error("Wispr returned no transcript");
  return transcript.data;
}

function extractDraft(transcript:string,menu:MenuRow[]) {
  const remaining=transcript.toLocaleLowerCase();
  const matches:Array<{start:number;end:number;menuItem:MenuRow;quantity:number}> = [];
  for(const item of menu){
    const name=item.name.toLocaleLowerCase();
    let from=0;
    while(true){
      const start=remaining.indexOf(name,from);
      if(start<0)break;
      const before=remaining.slice(0,start);
      const quantity=/(?:^|\s)(\d{1,2})\s+(?:x\s+)?$/i.exec(before)?.[1];
      matches.push({start,end:start+name.length,menuItem:item,quantity:quantity?Number(quantity):1});
      from=start+name.length;
    }
  }
  matches.sort((a,b)=>a.start-b.start||b.end-a.end);
  const accepted=matches.filter((item,index)=>index===0||item.start>=matches[index-1].end);
  const items=accepted.map(({menuItem,quantity})=>({menuItemId:menuItem.id,quantity,modifications:[]}));
  const unmatched:string[]=[];
  let cursor=0;
  for(const item of accepted){
    const gap=transcript.slice(cursor,item.start).replace(/[\s,.;:!?]+/g,"").trim();
    if(gap)unmatched.push(gap);
    cursor=item.end;
  }
  const tail=transcript.slice(cursor).replace(/[\s,.;:!?]+/g,"").trim();
  if(tail)unmatched.push(tail);
  return {items,unmatched};
}

export async function ai(request: Request, env: Env, actor: Actor) {
  if(actor.role!=="manager"&&actor.role!=="waiter")return failure("Staff role cannot draft orders",403);
  if(!aiEnabled(env))return failure("Wispr Flow API is not configured. Type the order or use host Wispr Flow dictation.",503);
  if(new URL(request.url).pathname==="/api/transcribe"){
    const mimeType=request.headers.get("content-type")?.split(";")[0];
    if(mimeType!=="audio/wav")return failure("Send a 16 kHz mono WAV recording",415);
    const audio=new Uint8Array(await request.arrayBuffer());
    if(audio.length<44)return failure("Recording is empty",400);
    try {
      const transcript=await transcribeWithWispr(env,audio,["auto"]);
      return Response.json({transcript});
    }catch{return failure("Wispr transcription failed. Try again or type the order.",502);}
  }
  const body=z.strictObject({transcript:transcriptSchema}).safeParse(await request.json().catch(()=>null));
  if(!body.success)return failure("Enter a transcript of up to 4,000 characters",400);
  const rows=await env.DB.prepare("SELECT id,name,modifiers FROM menu_items WHERE restaurant_id=? AND available=1")
    .bind(actor.restaurantId).all<{id:string;name:string;modifiers:string}>();
  const menu=rows.results.map(row=>({...row,modifiers:JSON.parse(row.modifiers) as string[]}));
  return Response.json(extractDraft(body.data.transcript,menu));
}

