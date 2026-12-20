// The standalone board demo owns its document. In the shared reader the PCB
// controls, event delegation and styles live in a separate shadow tree.
function getRoot(): Document | ShadowRoot {
  const host=document.getElementById('jw-pcb');
  const template=document.querySelector<HTMLTemplateElement>('#jw-pcb-template');
  if(!host||!template)return document;
  const root=host.attachShadow({mode:'open'});
  root.append(template.content.cloneNode(true));
  template.remove();
  return root;
}
export const panelRoot=getRoot();
