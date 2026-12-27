// Small synthetic commits for the scorer controls.
export const write=(runtimeStageId,key,value)=>({
  runtimeStageId,trace:[{path:key.replaceAll('.', '\u001f'),verb:'set'}],
  overwrite:key.split('.').reduceRight((child,k)=>({[k]:child}),value)
});
