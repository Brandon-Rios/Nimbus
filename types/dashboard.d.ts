import type { Bot, Mission } from './domain.js';
export interface Named {id:number; name:string}
interface Person extends Named { provider?:Bot['provider']; computer?:number }
interface Room extends Named {goal:string; members:number[]}
export interface Task {id:number; owner:number|null; status:string; title:string}
interface Run {
  id:number; bot_id:number; thread:string; status:string; prompt:string; source?:string;
  started_at?:number; ended_at?:number; fail_reason?:string; retry_of?:number; retried_by?:number;
}
interface Model { provider:string|null; model:string|null }
interface Quality extends Model {
  verified:number; selfReported:number; failed:number; tasks:number; score:number; bench:number; costPerVerified:number|null;
}
interface Insights {
  pending:{id:number; bot_id:number; tool:string; thread:string}[];
  rows:Run[];
  context?:number; window?:number; tokens?:{out:number}; files:string[]; pin:string; recent:{id:number; text:string}[];
  stats:(Model & {bot:number; count:number; success:number; tokens:number; failed:number; tools:number; first:number;
    asks:number; timed:number; seconds:number; cost:number})[];
}
interface Api {
  (path:'/api/activity'):Promise<{bots:(Named & {label:string})[]; active:Run[]}>;
  (path:`/api/runs?${string}`):Promise<{runs:Run[]; more:boolean}>;
  (path:`/api/runs/${string}/trajectory`):Promise<{run:Run; children:Run[]; events:{t:number; type:string; tool?:string; reason?:string; decision?:string}[]}>;
  (path:`/api/runs/${string}/retry`, options:{method:'POST'}):Promise<{runId:number;status:string}>;
  (path:`/api/rooms/${number}/tasks`):Promise<{tasks:Task[]}>;
  (path:`/api/rooms/${number}`, options:{method:'PATCH';body:object}):Promise<Room>;
  (path:'/api/missions'):Promise<{missions:Mission[]}>;
  (path:`/api/insights?${string}`):Promise<Insights>;
  (path:'/api/quality'):Promise<{quality:Quality[]; benchmarks:{title:string;goal:string;id:string}[]}>;
  (path:`/api/team-config?${string}`):Promise<unknown>;
  <T>(path:string, options:{method:'POST'|'DELETE'|'PATCH';body?:unknown}):Promise<T>;
}
interface Common {
  key:string|null;
  initialMessage?:number;
  S:{current?:{id:number}|null; data:{bots:Person[];rooms:Room[];projects?:(Named & {kind:string;repo?:string;archived?:number})[]}};
  api:Api;
  esc(value:unknown):string;
  refreshState():Promise<void>;
  openThread(thread:string):Promise<unknown>;
  closeModal():void;
  toast(message:string, options?:{type:string}):void;
  askConfirm(message:string,options:{ok:string;danger?:boolean}):Promise<boolean>;
}
export interface Dashboard extends Common {
  initial?:string;
  ICON:{close:string};
  flashMessage(id:number):void;
  bot(id:number):Person|undefined;
  avatar(bot:Person,size:number):string;
  modal(html:string,opts:{wide:boolean;cls:string}):HTMLElement;
  roomModal():unknown;
}
export interface MissionViews extends Common {
  name(id:number):string;
  options(list:Named[],id?:number|string|null):string;
  threadLink(key?:string,jump?:number):string;
  draw(tab?:string):Promise<void>;
}
