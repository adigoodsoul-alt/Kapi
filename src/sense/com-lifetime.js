// Every successful CoInitializeEx (including S_FALSE) owns one matching
// CoUninitialize. RPC_E_CHANGED_MODE means the host owns an apartment;
// we may use it, but must never uninitialize it ourselves.
export class ComLifetime {
  constructor(initialize,uninitialize){
    this.initialize=initialize;this.uninitialize=uninitialize;
    this.opened=false;this.owned=false;
  }
  open(){
    if(this.opened)return;
    const hr=this.initialize()|0;
    if(hr<0&&hr!== (0x80010106|0))throw Error('CoInitializeEx: 0x'+(hr>>>0).toString(16));
    this.opened=true;this.owned=hr>=0;
  }
  close(){
    const owned=this.owned;
    this.opened=this.owned=false;
    if(owned)this.uninitialize();
  }
}
