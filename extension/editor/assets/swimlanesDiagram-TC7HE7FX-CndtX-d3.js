import { c as createFlowDiagram, s as styles_default } from "./flowDiagram-KWPJA3E3-CqtGllJs.js";
import { _ as __name } from "./mermaid.core-B5TU530k.js";
import "./chunk-5VM5RSS4-BTXxZaLG.js";
import "./chunk-XXDRQBXY-TZKD4Pp4.js";
import "./chunk-WEXAMYUT-B9KU8YtN.js";
import "./chunk-GWA4HPMP-CZOWTuz5.js";
import "./index-BmGRAvjU.js";
import "./channel-bfMXU2fK.js";
var getStyles = /* @__PURE__ */ __name((options) => `${styles_default(options)}
  .swimlane.cluster:not([data-color-id]) rect {
    stroke: ${options.clusterBorder} !important;
  }
  [data-look="neo"].cluster rect {
    filter: none;
  }
`, "getStyles");
var styles_default2 = getStyles;
var diagram = createFlowDiagram({ styles: styles_default2 });
export {
  diagram
};
