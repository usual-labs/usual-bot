/**
 * Port of UsualUI/Pictures/PictureViewer.swift, PictureViewerPresenting.swift and
 * PictureActions.swift: one picture full size over the page, with next and previous through its
 * chat's others (`picturesIn`). ← and →, Esc, + and − and 0, a double click, a pinch or ⌘-scroll
 * to zoom, and a drag to move round a zoomed one; on a phone, swipe across to move and down to
 * close. Only the picture shown is fetched.
 */
import type { LucideIcon } from "lucide-react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  MessageSquareText,
  Share,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { announce } from "@/components/announce";
import { useDismissal } from "@/components/dismissal";
import type { MenuEntry } from "@/components/menu";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canShareFile,
  copyPicture,
  openInPreview,
  opensInPreview,
  saveAsLabel,
  saveFile,
  shareFile,
} from "@/features/files/fileActions";
import { usePageZoom } from "@/features/shell/menuBar";
import { useShellNavigation } from "@/features/shell/navigation";
import { useShell } from "@/features/shell/ShellContext";
import {
  fileName,
  MediaContext,
  useMediaSource,
} from "@/features/thread/mediaSource";
import { cn } from "@/lib/utils";
import type { TranscriptItem } from "@/model/chat/transcriptItem";
import type { RoomFile } from "@/model/rooms/roomMessages";
import { watch } from "@/model/watch/watch";
import { PictureStage } from "@/features/pictures/PictureStage";
import {
  type ChatPicture,
  fullSize,
  isZoomed,
  type MemberOf,
  pictureCaption,
  pictureIndex,
  picturesIn,
  type PictureZoom,
  pilePictures,
  spokenPicture,
  zoomedTo,
  zoomRange,
  zoomStep,
} from "@/features/pictures/chatPictures";

export interface PictureShowing {
  /** Oldest first. */
  pictures: ChatPicture[];
  start: number;
  /** Empty for pictures waiting in the message box. */
  chatName: string;
  contactId: string;
  /** A pile's: on a phone the next picture's edge shows. */
  peeks?: boolean;
}

/**
 * A chat's or room's picture viewer: `open` shows a picture among the chat's others, or alone when
 * it isn't one of them, and `openPile` only the pile's; `viewer` goes inside the conversation's
 * `MediaContext`.
 */
export function usePictureViewer(
  items: readonly TranscriptItem[],
  chatName: string,
  contactId: string,
  memberOf?: MemberOf,
  sent?: ReadonlyMap<number, readonly RoomFile[]>,
) {
  const [showing, setShowing] = useState<PictureShowing | null>(null);
  const latest = useRef({ items, chatName, contactId, memberOf, sent });
  useEffect(() => {
    latest.current = { items, chatName, contactId, memberOf, sent };
  });
  const open = useCallback((path: string, profile: string | null) => {
    const { items, chatName, contactId, memberOf, sent } = latest.current;
    const pictures = picturesIn(items, memberOf, sent);
    const start = pictureIndex(pictures, path, profile);
    const alone: ChatPicture = {
      id: "opened",
      path,
      name: fileName(path),
      profile,
      author: null,
      date: null,
      itemId: null,
    };
    setShowing(
      start === null
        ? { pictures: [alone], start: 0, chatName, contactId }
        : { pictures, start, chatName, contactId },
    );
  }, []);
  const openPile = useCallback(
    (paths: readonly string[], profile: string | null) => {
      const { items, chatName, contactId, memberOf, sent } = latest.current;
      setShowing({
        pictures: pilePictures(
          picturesIn(items, memberOf, sent),
          paths,
          profile,
        ),
        start: 0,
        chatName,
        contactId,
        peeks: paths.length > 1,
      });
    },
    [],
  );
  const viewer: ReactNode = showing && (
    <PictureViewer showing={showing} close={() => setShowing(null)} />
  );
  return { open, openPile, viewer };
}

// The Mac's are Liquid Glass. Dark here, so the white icon reads over a light picture too.
const glass =
  "flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/20 backdrop-blur-md outline-none hover:bg-black/60 focus-visible:ring-[3px] focus-visible:ring-white/70 disabled:cursor-default disabled:opacity-50";

/** Pictures full size over the page, from `showing.start`. */
export function PictureViewer({
  showing,
  close,
}: {
  showing: PictureShowing;
  close: () => void;
}) {
  const { dismiss, dialog, content } = useDismissal(close);
  const source = useMediaSource();
  const navigation = useShellNavigation();
  const { isPhone } = useShell();
  const [index, setIndex] = useState(showing.start);
  const [zoom, setZoom] = useState<PictureZoom>(fullSize);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const { pictures, chatName } = showing;
  const picture = pictures[Math.min(index, pictures.length - 1)];
  // A member's picture is read from its own profile.
  const pictureSource = useMemo(
    () =>
      source ? { ...source, profile: picture.profile ?? source.profile } : null,
    [source, picture.profile],
  );
  useEffect(
    () => watch("picture.opened", { of: showing.pictures.length }),
    [showing],
  );

  const step = (by: number) => {
    const next = index + by;
    if (next < 0 || next >= pictures.length) return;
    setIndex(next);
    setZoom(fullSize);
    setBlob(null);
    announce(spokenPicture(pictures[next], next, pictures.length, chatName));
  };

  const tell = (text: string) => {
    setNote(text);
    announce(text);
    setTimeout(
      () => setNote((current) => (current === text ? null : current)),
      1600,
    );
  };

  const copy = () => {
    if (!blob) return;
    void copyPicture(blob).then((copied) =>
      tell(
        copied
          ? "Copied"
          : "Couldn’t copy the picture. Your browser didn’t allow it.",
      ),
    );
  };

  const save = () => blob && saveFile(blob, picture.name);
  const shares = blob !== null && canShareFile(blob, picture.name);
  const share = () => blob && void shareFile(blob, picture.name);

  const showInChat =
    picture.itemId === null
      ? null
      : () => {
          close();
          navigation.openContact(showing.contactId, {
            messageId: picture.itemId ?? undefined,
            replace: true,
          });
        };

  const zoomIn = () =>
    setZoom((current) => zoomedTo(current, current.scale * zoomStep));
  const zoomOut = () =>
    setZoom((current) => zoomedTo(current, current.scale / zoomStep));

  usePageZoom({
    in: zoomIn,
    out: zoomOut,
    reset: () => setZoom(fullSize),
  });

  const onKeyDown = (event: React.KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey;
    if (
      !command &&
      !event.altKey &&
      !event.shiftKey &&
      event.key === "ArrowLeft"
    )
      step(-1);
    else if (
      !command &&
      !event.altKey &&
      !event.shiftKey &&
      event.key === "ArrowRight"
    )
      step(1);
    else if (event.key === "+" || event.key === "=") zoomIn();
    else if (event.key === "-") zoomOut();
    else if (event.key === "0") setZoom(fullSize);
    else if (
      command &&
      event.key.toLowerCase() === "c" &&
      !window.getSelection()?.toString()
    )
      copy();
    else return;
    event.preventDefault();
  };

  const menu = (): MenuEntry[] => [
    {
      kind: "item",
      label: "Copy",
      icon: Copy,
      onSelect: copy,
      disabled: !blob,
    },
    {
      kind: "item",
      label: saveAsLabel,
      icon: Download,
      onSelect: save,
      disabled: !blob,
    },
    ...(shares
      ? [
          {
            kind: "item",
            label: "Share",
            icon: Share,
            onSelect: share,
          } as const,
        ]
      : []),
    ...(opensInPreview
      ? [
          {
            kind: "item",
            label: "Open in Preview",
            icon: Eye,
            onSelect: () => blob && void openInPreview(blob, picture.name),
            disabled: !blob,
          } as const,
        ]
      : []),
    ...(showInChat
      ? [
          {
            kind: "item",
            label: "Show in Chat",
            icon: MessageSquareText,
            onSelect: showInChat,
          } as const,
        ]
      : []),
  ];

  const actions = (
    <>
      {showInChat && (
        <GlassButton
          label="Show in Chat"
          icon={MessageSquareText}
          onClick={showInChat}
        />
      )}
      <GlassButton label="Copy" icon={Copy} onClick={copy} disabled={!blob} />
      <GlassButton
        label={saveAsLabel}
        icon={Download}
        onClick={save}
        disabled={!blob}
      />
      {shares && <GlassButton label="Share" icon={Share} onClick={share} />}
    </>
  );
  const closeButton = (
    <DialogClose
      aria-label="Close"
      title="Close"
      className={cn(glass, "pointer-events-auto")}
    >
      <X className="size-4" aria-hidden="true" />
    </DialogClose>
  );
  // A phone's buttons get out of the way while you zoom in or swipe down.
  const hidesBars = isPhone && (isZoomed(zoom) || pulling);

  return (
    <Dialog {...dialog}>
      <DialogContent
        {...content}
        fillsWindow
        showCloseButton={false}
        onKeyDown={onKeyDown}
        // The same dark room in light and dark, as Photos shows pictures.
        className="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-black/90 p-0 text-white shadow-none sm:max-w-none"
      >
        <MediaContext.Provider value={pictureSource}>
          <PictureStage
            key={picture.id}
            picture={picture}
            zoom={zoom}
            setZoom={setZoom}
            onBlob={setBlob}
            step={step}
            close={dismiss}
            label={spokenPicture(picture, index, pictures.length, chatName)}
            menu={menu}
            neighbours={
              isPhone && showing.peeks
                ? [pictures[index - 1], pictures[index + 1]]
                : null
            }
            onPull={setPulling}
          />
        </MediaContext.Provider>
        {/* Clear of Usual Bot Desktop's traffic lights: beside them, or below them on the phone's layout. */}
        <div
          className={cn(
            "desktop-lights-row desktop-lights-below desktop-drag pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/55 to-transparent px-4 pt-3 pb-5 transition-opacity duration-150",
            hidesBars && "opacity-0",
          )}
        >
          {isPhone && closeButton}
          <div
            className={cn(
              "flex min-w-0 flex-col",
              isPhone
                ? "h-[38px] justify-center rounded-full bg-black/45 px-3 backdrop-blur-md"
                : "pointer-events-auto",
            )}
          >
            <DialogTitle
              className={cn(
                "truncate font-semibold text-white",
                isPhone ? "text-[13px] leading-4" : "text-[14px]",
              )}
            >
              {picture.name}
            </DialogTitle>
            <DialogDescription
              className={cn(
                "truncate",
                isPhone
                  ? "text-[11.5px] leading-4 text-white"
                  : "text-[12px] text-white/70",
              )}
            >
              {pictureCaption(picture, index, pictures.length, chatName)}
            </DialogDescription>
          </div>
          <span className="flex-1" />
          {!isPhone && (
            // One area, out to the window's edges, so a near miss isn't the backdrop, which closes.
            <div className="pointer-events-auto -mt-3 -mr-4 -mb-2 flex shrink-0 items-center gap-2 pt-3 pr-4 pb-2">
              {actions}
              <GlassButton
                label="Zoom Out"
                icon={ZoomOut}
                onClick={zoomOut}
                disabled={zoom.scale <= zoomRange.min}
              />
              <GlassButton
                label="Zoom In"
                icon={ZoomIn}
                onClick={zoomIn}
                disabled={zoom.scale >= zoomRange.max}
              />
              <span className="w-1.5" />
              {closeButton}
            </div>
          )}
        </div>
        {/* On a phone you swipe; elsewhere the arrows are beside the picture. */}
        <div className="pointer-events-none absolute inset-y-0 left-4 flex items-center phone:hidden">
          {index > 0 && (
            <button
              type="button"
              aria-label="Previous Picture"
              title="Previous Picture"
              onClick={() => step(-1)}
              className={cn(glass, "pointer-events-auto")}
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-4 flex items-center phone:hidden">
          {index < pictures.length - 1 && (
            <button
              type="button"
              aria-label="Next Picture"
              title="Next Picture"
              onClick={() => step(1)}
              className={cn(glass, "pointer-events-auto")}
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 pt-5 pb-[max(12px,env(safe-area-inset-bottom))] phone:bg-gradient-to-t phone:from-black/55 phone:to-transparent">
          {note && (
            <span className="rounded-full bg-black/60 px-3.5 py-2 text-[13px] font-medium text-white ring-1 ring-white/20 backdrop-blur-md">
              {note}
            </span>
          )}
          {isPhone && !hidesBars && (
            <div className="pointer-events-auto flex items-center gap-5">
              {actions}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GlassButton({
  label,
  icon: Icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={glass}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}
