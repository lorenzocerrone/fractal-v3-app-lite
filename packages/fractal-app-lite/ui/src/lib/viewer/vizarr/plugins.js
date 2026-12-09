// What the window adds to vizarr: the one place to plug in.
//
// A plugin is a React hook. The window calls each one on each render with what it
// knows (`context`), and gives what they answer to the component `Vizarr`:
//
//   context   dataset, node   the project, and the path of the node that the window opened
//             source          the address of that node on the server of the files
//             files           the address of the dataset there: a table beside the image is
//                             `${files}/<path of the table>`
//             query           the query of the address of the window (URLSearchParams)
//             info            what vizarr says of itself (its `ViewerInfo`), or null:
//                             sourceUrl, imageBounds, zInfo, tInfo, viewport, isLoading, trail
//             view            the camera as vizarr last reported it: { target: [x, y], zoom }
//             setView(view)   move the camera
//             setQuery(words) change words of the address of the window ({ key: value or null }),
//                             with no new load: what a reload, or a shared link, keeps
//
//   answer    layers          deck.gl layers, drawn over the image (`additionalLayers`).
//                             Take the layer classes from `./deck.js`, and keep the
//                             layers in a `useMemo`.
//             onClick(point)  a click, in the coordinates of the view; true takes the click,
//                             and vizarr then does nothing with it (`onPluginClick`)
//             onHover(point)  the point under the pointer, or null (`onPluginHover`)
//             cursor          the pointer over the image (`pluginCursor`)
//             panel           a React node, shown over the viewer
//
// A plugin that has nothing to add answers null. The list is fixed: React needs the
// same hooks in the same order on each render.
import { useProbe } from './probe.js';
import { useRegions } from './regions.jsx';

export const plugins = [useProbe, useRegions];
