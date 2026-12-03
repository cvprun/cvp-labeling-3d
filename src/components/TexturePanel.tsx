import {memo, useRef, useState} from 'react';

import {Crosshair, ImagePlus, Loader2} from 'lucide-react';

import Hint from '@/ui/Hint';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import {Button} from '@/ui/button';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import {cn} from '@/ui/cn';

interface TexturePanelProps {
  /** Object URL of the current texture image, or null when none is attached. */
  textureUrl: string | null;
  /** File name shown next to the title. */
  textureName: string | null;
  /** Upload/remove is in flight. */
  uploading: boolean;
  /** Last upload error, shown inline. */
  error: string | null;
  /** `accept` attribute for the file picker. */
  accept: string;
  /** Show the UV-registration CTA (texture present, cloud lacks native UVs,
   *  image decoded, and registration not already in progress). */
  canRegisterUv: boolean;
  /** A saved registration exists, so the CTA edits rather than starts. */
  hasSavedRegistration: boolean;
  onSelectFile: (file: File) => void;
  /** Switch the 3D view to the texture color mode. */
  onViewTexture: () => void;
  onRemove: () => void;
  onStartUvReg: () => void;
}

/**
 * Point cloud texture tab — attach/replace/remove the projected image and, when
 * the cloud has no native UVs, launch UV registration. Mirrors the flat look of
 * the other sidebar tabs; the enclosing tab panel owns the scroll.
 */
function TexturePanel({
  textureUrl,
  textureName,
  uploading,
  error,
  accept,
  canRegisterUv,
  hasSavedRegistration,
  onSelectFile,
  onViewTexture,
  onRemove,
  onStartUvReg,
}: TexturePanelProps) {
  const {t} = useEditorI18n();
  const [dragging, setDragging] = useState(false);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t('annotate.texture.title')}</h3>
        {textureName && (
          <Hint label={textureName}>
            <span className="truncate text-xs text-muted-foreground">
              {textureName}
            </span>
          </Hint>
        )}
      </div>

      {/* One drop target whether or not a texture exists: shows the preview when
          present, a placeholder prompt when empty. Dropping an image attaches or
          replaces the texture. */}
      <div
        className={cn(
          'relative overflow-hidden rounded border border-dashed transition-colors',
          dragging
            ? 'border-primary bg-primary/5'
            : 'border-muted-foreground/30 bg-muted/30'
        )}
        onDragOver={e => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={e => {
          e.preventDefault();
          setDragging(false);
        }}
        onDrop={e => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onSelectFile(f);
        }}
      >
        {textureUrl ? (
          <Hint label={t('annotate.texture.viewHint')}>
            <button
              type="button"
              className="block w-full"
              aria-label={t('annotate.texture.viewHint')}
              onClick={onViewTexture}
            >
              <img
                src={textureUrl}
                alt={textureName ?? t('annotate.texture.title')}
                className="max-h-48 w-full object-contain"
              />
            </button>
          </Hint>
        ) : (
          <button
            type="button"
            className="flex min-h-24 w-full flex-col items-center justify-center gap-1 px-3 py-6 text-center"
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus className="h-6 w-6 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">
              {t('annotate.texture.empty')}
            </span>
          </button>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            {textureUrl ? t('annotate.texture.replace') : t('annotate.texture.browse')}
          </button>
          {textureUrl && (
            <button
              type="button"
              className="text-xs text-destructive underline-offset-2 hover:underline disabled:opacity-50"
              onClick={() => setRemoveConfirmOpen(true)}
              disabled={uploading}
            >
              {t('annotate.texture.remove')}
            </button>
          )}
        </div>
        {error && (
          <Hint label={error}>
            <span className="truncate text-xs text-destructive">{error}</span>
          </Hint>
        )}
      </div>

      {/* UV registration: only when a texture exists, the cloud has no native
          UVs, and the image is decoded (dimensions known). */}
      {canRegisterUv && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 w-full text-xs"
          onClick={onStartUvReg}
        >
          <Crosshair className="mr-1 h-3.5 w-3.5" />
          {hasSavedRegistration ? t('annotate.uvReg.edit') : t('annotate.uvReg.start')}
        </Button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) onSelectFile(f);
          e.target.value = '';
        }}
      />

      <AlertDialog open={removeConfirmOpen} onOpenChange={setRemoveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('annotate.texture.removeConfirm.title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('annotate.texture.removeConfirm.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('annotate.texture.removeConfirm.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => onRemove()}
            >
              {t('annotate.texture.removeConfirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default memo(TexturePanel);
