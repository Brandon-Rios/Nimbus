// Optional bridges installed by the Android and Windows hosts and lazy vendor scripts.
interface Window {
  NimbusApp?: {checkUpdate?(): void; changeServer?(): void; saveFile?(name: string, mime: string, base64: string): void};
  NimbusDesktop?: { linked: boolean; settings?: number };
  NimbusPane?: boolean;
  NimbusHost?: import('../src/public/windows.js').WindowHost; // the main page, for its floating windows
  NimbusWin?: { draft(): import('../src/public/windows.js').Draft | null; kept?: boolean }; // a floating window, for the main page
  nimbusShare?: (share: {text?: string; files?: {name?:string; type?:string; data:string}[]}) => void;
  nimbusSettingsBack?: () => boolean;
  DocsAPI?: { DocEditor: new (id:string, options:object) => {destroyEditor():void} };
  QRCode?: new (host:Element, options:object) => object;
  webkitAudioContext?: typeof AudioContext;
  SpeechRecognition?: new () => NimbusSpeech;
  webkitSpeechRecognition?: new () => NimbusSpeech;
}
interface NimbusSpeech {
  lang:string;
  interimResults:boolean;
  continuous:boolean;
  onresult:(event:{resultIndex:number; results:SpeechRecognitionResultList})=>void;
  onend:()=>void;
  onerror:(event?:{error?:string})=>void;
  start():void;
  stop():void;
  abort():void;
}
declare module '*/vendor/xterm/xterm.mjs' {
  export class Terminal {
    constructor(options: object);
    cols: number;
    rows: number;
    open(host: Element): void;
    loadAddon(addon: object): void;
    onData(callback: (text: string) => void): void;
    write(text: string): void;
    focus(): void;
    dispose(): void;
  }
}
declare module '*/vendor/xterm/addon-fit.mjs' {
  export class FitAddon { fit(): void }
}
declare module '*/vendor/codemirror/cm.js' {
  export function createEditor(host: Element, options: object): object;
}
interface Window { chrome?: {webview?: {postMessage(message:object):void}} }
