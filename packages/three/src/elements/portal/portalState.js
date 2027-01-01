/**
 * @import {Group, Object3D} from 'three';
 * @import {Effect, Signal, UpdateChannel} from 'justdom-signal';
 * @import {InteractionManager} from '../../interactions.js';
 * @import {PortalPlugin} from '../plugins.js';
 * @import {Curve} from '../curve.js';
 * @import {PaintBatch} from '../paint/paintBatch.js';
 * @import {BoxBatch} from '../paint/boxBatch.js';
 * @import {TextBatch} from '../paint/textBatch.js';
 * @import {ScrollDrags} from '../input/scroll.js';
 * @import {Forwarder} from '../input/pointerForwarding.js';
 * @import {createTextScale} from '../textScale.js';
 * @import {TextPreparer} from '../textPrepare.js';
 * @import {DomMirror, createAnimationClock} from 'justdom-mirror';
 * @import {registerPanel} from '../input/dragAndDrop.js';
 * @import {createBlocker, createDepthQuad} from '../blocker.js';
 * @import {LayerOrder} from '../paint/layerOrder.js';
 * @import {createFrameRequester} from './frameRequester.js';
 * @import {OutlineHost} from '../dev/outlines.js';
 * @import {PanelHandles} from '../panelHandles.js';
 * @import {createLoadingFrame} from './loadingFrame.js';
 * @import {bindUpdateIndicator} from './portalUpdateIndicator.js';
 * @import {PortalScheduler} from './portalScheduler.js';
 * @import {KeyboardHost} from '../input/keyboardHost.js';
 * @import {bindPortalKeyboard} from './portalKeyboard.js';
 * @import {createPortalPump} from './portalPump.js';
 * @import {OwnBox} from './portalNodes.js';
 */

/**
 * What one panel keeps while it is up: everything `buildPortal` in
 * `portal.js` builds that its own functions, and the ones in
 * `portalNodes.js`, `portalLoading.js`, `portalWatchers.js` and
 * `portalContainer.js` it hands this to, read after the build.
 * Construction-only values, such as most of the options, stay local to
 * `buildPortal`.
 *
 * @typedef {object} PortalState
 * @property {WeakKey} ctx The context the panel's nodes are built with,
 *   derived from the caller's as the build goes.
 * @property {HTMLElement | undefined} root The element the page handed
 *   over, if it did.
 * @property {boolean} atomic
 * @property {((loading: boolean) => void) | undefined} onLoadingChanged
 * @property {InteractionManager} interactionManager
 * @property {Group} containerObject
 * @property {Curve | null} curve How the panel is bent, null for a flat one.
 * @property {readonly PortalPlugin[]} plugins
 * @property {PaintBatch} paintBatch
 * @property {BoxBatch} boxBatch
 * @property {TextBatch} textBatch
 * @property {ScrollDrags} panelScrolls
 * @property {Forwarder} forwarder
 * @property {ReturnType<typeof createTextScale> | null} textScale
 * @property {TextPreparer | null} textPreparer
 * @property {() => void} stopFlushing
 * @property {WeakMap<Node, Object3D>} nodeToObject
 * @property {WeakMap<Object3D, Node>} objectToNode
 * @property {WeakMap<Object3D, () => void>} objectToCleanup
 * @property {DomMirror} mirror
 * @property {HTMLElement} containerElement
 * @property {ReturnType<typeof registerPanel>["panel"]} panel
 * @property {() => void} unregisterPanel
 * @property {ReturnType<typeof createBlocker> | null} blocker
 * @property {ReturnType<typeof createDepthQuad>} depthQuad
 * @property {LayerOrder} layerOrder
 * @property {ReturnType<typeof createFrameRequester>} requestFrames
 * @property {boolean} hasFrames
 * @property {OutlineHost | null} outlines
 * @property {boolean} clockSampling
 * @property {boolean} pumpQueued
 * @property {boolean} pumpBehind Whether the pump's last tick ended with its
 *   work unfinished.
 * @property {PanelHandles | null} handles
 * @property {Signal<boolean>} drawn
 * @property {ReturnType<typeof createLoadingFrame> | null} loadingFrameObject
 * @property {() => void} stopLoadingFrame
 * @property {() => void} showLoadingFrame
 * @property {() => void} startLoadingFrame
 * @property {ReturnType<typeof bindUpdateIndicator> | null} updateIndicator
 * @property {UpdateChannel | null} channel
 * @property {UpdateChannel | null} motionChannel
 * @property {PortalScheduler | null} sceneScheduler
 * @property {KeyboardHost | null} ownKeyboardHost
 * @property {ReturnType<typeof bindPortalKeyboard> | null} portalKeyboard
 * @property {WeakSet<Node>} templateNodes
 * @property {boolean} sawContent
 * @property {Set<Node>} pendingAttachments
 * @property {Set<Node>} pendingRemovals
 * @property {OwnBox | null} ownBox The box of the root itself, for a panel
 *   that draws it.
 * @property {ReturnType<typeof createPortalPump> | null} pump
 * @property {Effect} resizeEffect
 * @property {MutationObserver} mutationObserver
 * @property {import('../../frameTiming.js').FrameWork} work How the panel
 *   charges its work to the scene's frame timing.
 * @property {ReturnType<typeof createAnimationClock>} animationClock
 * @property {(event: Event) => void} onScroll The container's scroll
 *   listener, kept so that the release removes the function it added.
 * @property {(event: Event) => void} onLoad The container's load listener,
 *   kept for the same.
 * @property {() => void} onFontsLoaded The document's `loadingdone`
 *   listener, kept for the same.
 * @property {() => void} stopWatchingPage
 * @property {(() => void) | null} loadFrame
 * @property {Set<Node>} loaded
 * @property {() => void} stopWatchingStyles
 * @property {() => void} stopWatchingAncestors
 * @property {boolean} released
 * @property {Signal<boolean>} loading
 */

export {};
