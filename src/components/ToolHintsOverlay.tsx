import {memo, useEffect, useState} from 'react';

import {ChevronDown, ChevronUp, MousePointerClick} from 'lucide-react';

import Hint from '@/ui/Hint';
import {sceneNavFor, TOOL_DEF_MAP, toolHelpFor, type HelpRow} from '@/constants/tools';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {cn} from '@/ui/cn';
import type {EditorTool} from '@/store/annotation-editor';

import HelpRowList, {Kbd} from '@/components/ToolHelp';

interface ToolHintsOverlayProps {
  activeTool: EditorTool;
  // Point-cloud segmentation gesture option, shown while a segment tool is
  // active. It lives in this card so the scene itself stays uncovered. Instance targeting lives in the objects panel.
  /** Surface (occlusion-aware) vs through (frustum) region selection. */
  segScope?: 'surface' | 'through';
  onSegScopeChange?: (scope: 'surface' | 'through') => void;
  /**
   * For tools whose shortcut cycles a variant (guide mode, dimension kind): the
   * current variant and how to change it. Shown as a segmented control at the top
   * of the card so the active variant is visible, not just inferred from repeated
   * key presses.
   */
  variant?: {
    /** Section heading, e.g. "Mode" or "Kind". */
    label: string;
    /** Currently selected option value. */
    value: string;
    options: readonly {value: string; label: string}[];
    onChange: (value: string) => void;
  };
  /**
   * Live placement state for a multi-click tool: what the next click does,
   * right where the click-sequence list used to be. Reading "pick the vertex"
   * beats counting clicks against a static "side, vertex, side" line. Keep it
   * to one short line — this row carries no tooltip.
   */
  placementStatus?: string;
  /**
   * Replaces the tool's default placement help rows. Used for tools whose click
   * sequence changes with the active variant (guide axis vs segment, dimension
   * aligned/axis vs angle), so the hint matches what the next clicks will do.
   */
  helpOverride?: readonly HelpRow[];
}

/** Tokens for the keys currently held, used to highlight the matching badges. */
function keyTokens(e: KeyboardEvent): string[] {
  const k = e.key;
  if (k === ' ' || e.code === 'Space') return ['Space'];
  if (k === 'Enter') return ['Enter'];
  if (k === 'Delete' || k === 'Backspace') return ['Del'];
  if (k === 'Tab') return ['Tab'];
  if (k === 'Escape') return ['Esc'];
  if (k === 'ArrowLeft') return ['←', 'Arrow'];
  if (k === 'ArrowRight') return ['→', 'Arrow'];
  if (k === 'ArrowUp') return ['↑', 'Arrow'];
  if (k === 'ArrowDown') return ['↓', 'Arrow'];
  if (k.length === 1) return [/[a-z]/i.test(k) ? k.toUpperCase() : k];
  return [];
}

/**
 * Bottom-left card listing the active tool's interactions plus its contextual
 * options (tool variant, segmentation scope, placement step). Keys light up while held so
 * the available controls for the current tool are always one glance away.
 */
function ToolHintsOverlay({
  activeTool,
  segScope,
  onSegScopeChange,
  variant,
  placementStatus,
  helpOverride,
}: ToolHintsOverlayProps) {
  const {t} = useEditorI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [pressed, setPressed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const sync = (e: KeyboardEvent, down: boolean) => {
      setPressed(prev => {
        const next = new Set(prev);
        if (e.shiftKey) next.add('Shift');
        else next.delete('Shift');
        if (e.ctrlKey || e.metaKey) next.add('Ctrl');
        else next.delete('Ctrl');
        for (const tok of keyTokens(e)) {
          if (down) next.add(tok);
          else next.delete(tok);
        }
        return next;
      });
    };
    const onDown = (e: KeyboardEvent) => sync(e, true);
    const onUp = (e: KeyboardEvent) => sync(e, false);
    const onBlur = () => setPressed(new Set());
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const def = TOOL_DEF_MAP[activeTool];
  if (!def) return null;
  const Icon = def.icon;

  const isSegTool = activeTool === 'segment-lasso' || activeTool === 'segment-rect';
  const helpRows = helpOverride ?? toolHelpFor(activeTool);
  const sceneNav = sceneNavFor(activeTool);

  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-10 w-60 rounded-lg border bg-background/90 text-popover-foreground shadow-md backdrop-blur">
      <button
        type="button"
        onClick={() => setCollapsed(c => !c)}
        className="flex w-full items-center gap-2 rounded-t-lg px-3 py-2 hover:bg-accent/50"
        aria-expanded={!collapsed}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span className="flex-1 text-left text-sm font-semibold">
          {t(def.labelKey as 'annotate.tools.select')}
        </span>
        <Kbd active={pressed.has(def.shortcut.toUpperCase())}>{def.shortcut}</Kbd>
        {collapsed ? (
          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        )}
      </button>
      {!collapsed && (
        <div className="border-t px-3 py-2">
          {variant && variant.options.length > 0 && (
            <div className="mb-2 border-b pb-2">
              <div className="mb-1 text-[10px] font-semibold uppercase text-muted-foreground">
                {variant.label}
              </div>
              <div
                className="flex items-center overflow-hidden rounded border text-xs"
                role="group"
                aria-label={variant.label}
              >
                {variant.options.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={variant.value === option.value}
                    className={cn(
                      'flex-1 px-2 py-1',
                      variant.value === option.value
                        ? 'bg-primary text-primary-foreground'
                        : 'hover:bg-accent'
                    )}
                    onClick={() => variant.onChange(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isSegTool && onSegScopeChange && segScope && (
            <div className="mb-2 border-b pb-2">
              <Hint label={t('annotate.segScope.hint')}>
                <div
                  className="flex items-center overflow-hidden rounded border text-xs"
                  role="group"
                  aria-label={t('annotate.segScope.label')}
                >
                  {(['surface', 'through'] as const).map(scope => (
                    <button
                      key={scope}
                      type="button"
                      aria-pressed={segScope === scope}
                      className={cn(
                        'flex-1 px-2 py-1',
                        segScope === scope
                          ? 'bg-primary text-primary-foreground'
                          : 'hover:bg-accent'
                      )}
                      onClick={() => onSegScopeChange(scope)}
                    >
                      {t(
                        scope === 'surface'
                          ? 'annotate.segScope.surface'
                          : 'annotate.segScope.through'
                      )}
                    </button>
                  ))}
                </div>
              </Hint>
            </div>
          )}
          {placementStatus && (
            <div className="mb-2 flex items-center gap-1.5 rounded border border-primary/40 bg-primary/10 px-2 py-1.5">
              <MousePointerClick className="h-3.5 w-3.5 shrink-0 text-primary" />
              {/* truncate + min-w-0: a long step never wraps the card open. */}
              <span className="min-w-0 flex-1 truncate text-xs font-medium">
                {placementStatus}
              </span>
            </div>
          )}
          <HelpRowList rows={helpRows} pressed={pressed} />
          <div className="mt-2 border-t pt-2">
            <HelpRowList rows={sceneNav} pressed={pressed} />
          </div>
        </div>
      )}
    </div>
  );
}

export default memo(ToolHintsOverlay);
