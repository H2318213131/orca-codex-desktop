// Desktop 26.1212 shortened its bundled exports. Select a coherent set, never guess by function arity.
export const desktopExports = `
  const modules=bridge.runtime?.c
  const compactNames=!!modules?.ndjw?.exports?.G && !!modules?.Wbxh?.exports?.M &&
    typeof modules?.Wbxh?.exports?.F==='function' && !modules.ndjw.exports.Gv
  const names=compactNames?{
    create:'N',selected:'Z',select:'y',resume:'R',permission:'i',inputs:'j',
    archived:'N',archiving:'Z',mode:'e',flag:'J',settings:'M',model:'y6',
    start:'t',pending:'I',entries:'C',blocked:'M',assigned:'W',roots:'Rp',
    serverId:'T',clientId:'J',binding:'i',pins:'S',pin:'e',unpin:'x'
  }:{
    create:'Nw',selected:'Gt',select:'yN',resume:'R9',permission:'ie',inputs:'jQ',
    archived:'u4',archiving:'ZA',mode:'e2',flag:'JW',settings:'M9',model:'Zs',
    start:'tv',pending:'IQ',entries:'Cb',blocked:'Mo',assigned:'Gm',roots:'m8',
    serverId:'Tl',clientId:'JJ',binding:'iB',pins:'S6',pin:'NT',unpin:'xm'
  }
  const localThreadPath=id=>compactNames?'/local/'+id:modules?.meUz?.exports?._RT?.(id)
`
