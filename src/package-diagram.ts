import type { ProductIdentity } from './pricing';
import { sameProduct } from './catalog';

/** The manufacturer drew this pin table as an image; PDF text extraction omits it. */
export function packageDiagram(part: ProductIdentity) {
  if (sameProduct(part,{code:'C111272',model:'S8050'})) return {
    url:'https://atta.szlcsc.com/upload/public/pdf/source/20251028/4DDFCA157AC89EAD25DB09E2D8CEF809.pdf',
    sha256:'7333a9306dc84334e4ef619d52239f13c4c037ceae590f82ff87489027cd812f',
    page:1, section:'时科 REV08.1 · SOT-23 封装图', text:'时科 S8050 的 SOT-23 封装图标明，1 脚为基极 B，2 脚为发射极 E，3 脚为集电极 C。',
    npn:{base:'1', emitter:'2', collector:'3'},
  };
}
