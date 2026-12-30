import { fieldRelations } from './rules/field-relations.js'
import { keyboardModal } from './rules/keyboard-modal.js'
import { contrastControls } from './rules/contrast-controls.js'
import { textReflow } from './rules/text-reflow.js'
import { structureStatus } from './rules/structure-status.js'
import { axeRule } from './axe.js'
import { axeAria } from './rules/axe-aria.js'
import { contrast } from './rules/contrast.js'
import { govBanner } from './rules/gov-banner.js'
import { searchInputOnResults } from './rules/search-input-on-results.js'
import { searchOnEveryScreen } from './rules/search-on-every-screen.js'
import { searchResetConditions } from './rules/search-reset-conditions.js'
import { searchResultCount } from './rules/search-result-count.js'
import { searchScopeShown } from './rules/search-scope-shown.js'
import { skipLink } from './rules/skip-link.js'
import { targetSize } from './rules/target-size.js'
import { zoomFiveSteps } from './rules/zoom-five-steps.js'
import { zoomPersists } from './rules/zoom-persists.js'
import { zoomScalesText } from './rules/zoom-scales-text.js'
import type { RuntimeRule } from './types.js'

export const RUNTIME_RULES: readonly RuntimeRule[] = [
  zoomScalesText,
  zoomFiveSteps,
  zoomPersists,
  govBanner,
  skipLink,
  searchOnEveryScreen,
  searchInputOnResults,
  searchResultCount,
  searchScopeShown,
  searchResetConditions,
  targetSize,
  contrast,
  axeAria,
  axeRule('krds/image-alternative'),
  axeRule('krds/document-title'),
  axeRule('krds/document-language'),
  axeRule('krds/input-name'),
  fieldRelations,
  keyboardModal,
  contrastControls,
  textReflow,
  structureStatus,
]
