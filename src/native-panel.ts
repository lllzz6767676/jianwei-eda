import './workspace-panel';
import '../pcb/src/panel';
import './panel';

// Signal readiness only after both view subscriptions are installed.
if(typeof eda!=='undefined')eda.sys_MessageBus.publish('jianwei-workspace:request',{action:'ready'});
