import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface DashboardWidgetConfig {
  id: string;
  title: string;
  render: () => ReactNode;
}

interface PersistedWidgetLayout {
  order: string[];
  wideIds: string[];
}

function loadLayout(
  storageKey: string,
  defaultIds: string[],
): PersistedWidgetLayout {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { order: defaultIds, wideIds: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedWidgetLayout>;
    const validOrder = (parsed.order ?? []).filter((id) =>
      defaultIds.includes(id),
    );
    const missing = defaultIds.filter((id) => !validOrder.includes(id));
    const validWide = (parsed.wideIds ?? []).filter((id) =>
      defaultIds.includes(id),
    );
    return { order: [...validOrder, ...missing], wideIds: validWide };
  } catch {
    return { order: defaultIds, wideIds: [] };
  }
}

function SortableWidgetCard({
  id,
  title,
  isWide,
  index,
  total,
  onMove,
  onToggleSize,
  children,
}: {
  id: string;
  title: string;
  isWide: boolean;
  index: number;
  total: number;
  onMove: (id: string, delta: -1 | 1) => void;
  onToggleSize: (id: string) => void;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'relative rounded-lg transition-shadow',
        isWide ? 'md:col-span-2' : 'col-span-1',
        isDragging && 'z-20 opacity-85 shadow-xl ring-2 ring-primary',
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1 px-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${title}`}
          className="inline-flex cursor-grab items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
          <span>{title}</span>
        </button>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            disabled={index === 0}
            aria-label={`Move ${title} earlier`}
            onClick={() => onMove(id, -1)}
          >
            <ArrowLeft className="h-3 w-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            disabled={index === total - 1}
            aria-label={`Move ${title} later`}
            onClick={() => onMove(id, 1)}
          >
            <ArrowRight className="h-3 w-3" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            aria-label={
              isWide ? `Shrink ${title} card` : `Expand ${title} card`
            }
            onClick={() => onToggleSize(id)}
          >
            {isWide ? (
              <Minimize2 className="h-3 w-3" />
            ) : (
              <Maximize2 className="h-3 w-3" />
            )}
          </Button>
        </div>
      </div>
      {children}
    </div>
  );
}

export function DraggableDashboardGrid({
  userId,
  scope,
  widgets,
}: {
  userId: number | string;
  scope: string;
  widgets: DashboardWidgetConfig[];
}) {
  const storageKey = `queueguard.dashboard.layout.${userId}.${scope}`;
  const defaultIds = widgets.map((w) => w.id);

  const [layout, setLayout] = useState<PersistedWidgetLayout>(() =>
    loadLayout(storageKey, defaultIds),
  );

  useEffect(() => {
    setLayout(loadLayout(storageKey, defaultIds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, defaultIds.join(',')]);

  const persist = useCallback(
    (next: PersistedWidgetLayout) => {
      setLayout(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [storageKey],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = layout.order.indexOf(String(active.id));
    const newIdx = layout.order.indexOf(String(over.id));
    if (oldIdx !== -1 && newIdx !== -1) {
      persist({ ...layout, order: arrayMove(layout.order, oldIdx, newIdx) });
    }
  };

  const handleMove = (id: string, delta: -1 | 1) => {
    const idx = layout.order.indexOf(id);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= layout.order.length) return;
    persist({ ...layout, order: arrayMove(layout.order, idx, nextIdx) });
  };

  const handleToggleSize = (id: string) => {
    const isWide = layout.wideIds.includes(id);
    const wideIds = isWide
      ? layout.wideIds.filter((x) => x !== id)
      : [...layout.wideIds, id];
    persist({ ...layout, wideIds });
  };

  const orderedWidgets = layout.order
    .map((id) => widgets.find((w) => w.id === id))
    .filter((w): w is DashboardWidgetConfig => Boolean(w));

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground"
          onClick={() => persist({ order: defaultIds, wideIds: [] })}
        >
          <RotateCcw className="h-3 w-3" />
          Reset widget layout
        </Button>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={layout.order} strategy={rectSortingStrategy}>
          <div className="grid gap-4 md:grid-cols-3">
            {orderedWidgets.map((w, idx) => (
              <SortableWidgetCard
                key={w.id}
                id={w.id}
                title={w.title}
                isWide={layout.wideIds.includes(w.id)}
                index={idx}
                total={orderedWidgets.length}
                onMove={handleMove}
                onToggleSize={handleToggleSize}
              >
                {w.render()}
              </SortableWidgetCard>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
