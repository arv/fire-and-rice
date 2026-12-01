/* A static import, which carries the attribute plain node asks for. On a
 * lazy import Vite's dev server leaves the attribute on, and the browser then
 * refuses the module it serves. */
import map from './province.map.json' with {type: 'json'};
export default map;
