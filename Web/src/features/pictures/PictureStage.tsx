/**
 * The picture itself in the viewer (PictureViewer.tsx), and what a pointer, a finger or a wheel does
 * to it: ⌘-scroll, a pinch, a double click or tap to zoom, a drag to move round a zoomed one, and on
 * a phone a swipe across to move or down to close. A click beside it closes (`PictureClick`).
 */
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type MenuEntry, ContextMenuEntries } from "@/components/menu";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useGatewayFile } from "@/features/thread/mediaSource";
import { cn } from "@/lib/utils";
import {
  type ChatPicture,
  clickCloses,
  isZoomed,
  movedZoom,
  type PictureZoom,
  toggledZoom,
  zoomedTo,
} from "@/features/pictures/chatPictures";

/** A picture's bytes: a waiting one's own, or the file on the gateway. */
function usePictureBytes(picture: ChatPicture) {
  const { phase, retry } = useGatewayFile(picture.blob ? null : picture.path);
  const [own, setOwn] = useState<string | null>(null);
  useEffect(() => {
    if (!picture.blob) return;
    const url = URL.createObjectURL(picture.blob);
    setOwn(url);
    return () => URL.revokeObjectURL(url);
  }, [picture.blob]);
  return {
    phase:
      picture.blob && own
        ? ({ kind: "ready", url: own, blob: picture.blob } as const)
        : phase,
    retry,
  };
}

interface StageProps {
  picture: ChatPicture;
  zoom: PictureZoom;
  setZoom: (
    zoom: PictureZoom | ((current: PictureZoom) => PictureZoom),
  ) => void;
  onBlob: (blob: Blob | null) => void;
  step: (by: number) => void;
  close: () => void;
  label: string;
  /** The picture's right-click menu. */
  menu: () => MenuEntry[];
  /** A phone, in a pile: the pictures either side show at the screen's edges. */
  neighbours: [ChatPicture | undefined, ChatPicture | undefined] | null;
  /** Told while a finger pulls it down to close, for the buttons to get out of the way. */
  onPull: (pulling: boolean) => void;
}

/** The picture itself, and what a pointer, a finger or a wheel does to it. */
export function PictureStage({
  picture,
  zoom,
  setZoom,
  onBlob,
  step,
  close,
  label,
  menu,
  neighbours,
  onPull,
}: StageProps) {
  const { phase, retry } = usePictureBytes(picture);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  // A pinch holds the gesture until every finger is up, so the one lifted last doesn't drag.
  const gesture = useRef({
    startX: 0,
    startY: 0,
    distance: null as number | null,
    pinch: 1,
    pinching: false,
    lastTap: 0,
    type: "mouse",
    beside: false,
    pressedAt: 0,
  });
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [pinch, setPinch] = useState(1);
  /** When a press could last have been meant for something else: the window coming forward, or a menu closing. */
  const quietSince = useRef(performance.now());
  const moving = drag.x !== 0 || drag.y !== 0 || pinch !== 1;

  useEffect(() => {
    onBlob(phase.kind === "ready" ? phase.blob : null);
  }, [phase, onBlob]);

  useEffect(() => {
    const took = () => (quietSince.current = performance.now());
    window.addEventListener("focus", took);
    return () => window.removeEventListener("focus", took);
  }, []);

  // ⌘-scroll or a trackpad pinch zooms; a zoomed picture scrolls round. Not passive, to keep the page still.
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey)
        setZoom((current) =>
          zoomedTo(current, current.scale * Math.exp(-event.deltaY * 0.01)),
        );
      else
        setZoom((current) =>
          movedZoom(
            current,
            -event.deltaX,
            -event.deltaY,
            element.clientWidth,
            element.clientHeight,
          ),
        );
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    gesture.current.type = event.pointerType;
    if (pointers.current.size === 2) {
      gesture.current.distance = distance();
      gesture.current.pinching = true;
      setDrag({ x: 0, y: 0 });
    } else if (pointers.current.size === 1) {
      gesture.current.beside =
        event.button === 0 &&
        !(event.target as Element).closest("[data-picture]");
      gesture.current.pressedAt = performance.now();
      gesture.current.startX = event.clientX;
      gesture.current.startY = event.clientY;
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 2 && gesture.current.distance) {
      gesture.current.pinch = distance() / gesture.current.distance;
      setPinch(gesture.current.pinch);
    } else if (pointers.current.size === 1 && !gesture.current.pinching) {
      const next = {
        x: event.clientX - gesture.current.startX,
        y: event.clientY - gesture.current.startY,
      };
      setDrag(next);
      if (event.pointerType !== "mouse" && !isZoomed(zoom))
        onPull(next.y > 20 && next.y > Math.abs(next.x));
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    const element = stage.current;
    if (gesture.current.pinching) {
      const pinched = gesture.current.pinch;
      if (pinched !== 1)
        setZoom((current) => zoomedTo(current, current.scale * pinched));
      gesture.current.pinch = 1;
      gesture.current.distance = null;
      setPinch(1);
      if (pointers.current.size === 0) gesture.current.pinching = false;
      return;
    }
    if (pointers.current.size > 0) return;
    const moved = {
      x: event.clientX - gesture.current.startX,
      y: event.clientY - gesture.current.startY,
    };
    // It fades from where it was pulled to.
    if (
      event.pointerType !== "mouse" &&
      !isZoomed(zoom) &&
      moved.y > 120 &&
      moved.y >= Math.abs(moved.x)
    )
      return close();
    setDrag({ x: 0, y: 0 });
    onPull(false);
    if (
      event.pointerType === "mouse" &&
      clickCloses({
        beside: gesture.current.beside,
        zoomed: isZoomed(zoom),
        moved,
        pressedAt: gesture.current.pressedAt,
        quietSince: quietSince.current,
      })
    )
      return close();
    if (isZoomed(zoom)) {
      if (element)
        setZoom((current) =>
          movedZoom(
            current,
            moved.x,
            moved.y,
            element.clientWidth,
            element.clientHeight,
          ),
        );
    } else if (event.pointerType !== "mouse") {
      if (Math.abs(moved.x) > Math.abs(moved.y) && Math.abs(moved.x) > 60)
        step(moved.x < 0 ? 1 : -1);
    }
    // A finger's double tap; a mouse's double click is `onDoubleClick`.
    if (event.pointerType !== "mouse" && Math.hypot(moved.x, moved.y) < 10) {
      const now = event.timeStamp;
      if (now - gesture.current.lastTap < 300) {
        setZoom(toggledZoom);
        gesture.current.lastTap = 0;
      } else gesture.current.lastTap = now;
    }
  };

  // Zoomed, a drag moves the picture; at full size a finger's drag follows across, or down to close.
  const offset = isZoomed(zoom)
    ? { x: zoom.x + drag.x, y: zoom.y + drag.y }
    : Math.abs(drag.x) > Math.abs(drag.y)
      ? { x: drag.x, y: 0 }
      : { x: 0, y: Math.max(0, drag.y) };
  const scale = zoom.scale * pinch;

  return (
    <div
      ref={stage}
      className={cn(
        "relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden px-[72px] py-16 select-none phone:py-0",
        neighbours ? "phone:px-5" : "phone:px-0",
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // Some browsers make a double tap a double click too, which would zoom back out.
      onDoubleClick={() =>
        gesture.current.type === "mouse" &&
        !gesture.current.beside &&
        setZoom(toggledZoom)
      }
    >
      {neighbours && !isZoomed(zoom) && (
        <>
          {neighbours[0] && (
            <Neighbour
              key={neighbours[0].id}
              picture={neighbours[0]}
              at={{ left: "calc(-100% + 32px)" }}
              by={offset.x}
            />
          )}
          {neighbours[1] && (
            <Neighbour
              key={neighbours[1].id}
              picture={neighbours[1]}
              at={{ left: "calc(100% - 32px)" }}
              by={offset.x}
            />
          )}
        </>
      )}
      {phase.kind === "ready" ? (
        <ContextMenu
          onOpenChange={(open) =>
            !open && (quietSince.current = performance.now())
          }
        >
          <ContextMenuTrigger asChild>
            <img
              data-picture=""
              src={phase.url}
              alt={label}
              draggable={false}
              className={cn(
                "max-h-full max-w-full object-contain",
                !moving && "transition-transform duration-200 ease-out",
                isZoomed(zoom) ? "cursor-grab" : "cursor-zoom-in",
              )}
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
              }}
            />
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuEntries entries={menu()} />
          </ContextMenuContent>
        </ContextMenu>
      ) : phase.kind === "failed" ? (
        <div
          data-picture=""
          className="flex max-w-80 flex-col items-center gap-2.5 px-8 text-center text-[13px] text-white/80"
        >
          <span>{phase.message}</span>
          <button
            type="button"
            onClick={retry}
            className="cursor-pointer rounded-full border border-white/30 px-3 py-1 text-[13px] text-white outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-white/60"
          >
            Try Again
          </button>
        </div>
      ) : (
        // The room it will fill: a click on the spinner doesn't close.
        <span
          data-picture=""
          className="flex size-full items-center justify-center"
        >
          <LoaderCircle
            className="size-5 animate-spin text-white/70"
            role="status"
            aria-label={`Getting ${picture.name}`}
          />
        </span>
      )}
    </div>
  );
}

/** A pile's picture before or after this one: 12 px of it at the screen's edge. */
function Neighbour({
  picture,
  at,
  by,
}: {
  picture: ChatPicture;
  at: { left: string };
  by: number;
}) {
  const { phase } = usePictureBytes(picture);
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 flex w-full items-center justify-center px-5"
      style={{ ...at, transform: `translateX(${by}px)` }}
    >
      {phase.kind === "ready" ? (
        <img
          src={phase.url}
          alt=""
          draggable={false}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <span className="h-40 w-full bg-white/10" />
      )}
    </span>
  );
}
