import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { ReactNode } from "react";

import { moveSuperpin } from "./superpinStore";

/** A second row for the same thread must never register with the section drop planner. */
export function SuperpinRows({ keys, children }: { keys: string[]; children: ReactNode }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) =>
        closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter(({ id }) =>
            keys.includes(String(id)),
          ),
        })
      }
      modifiers={[restrictToVerticalAxis]}
      onDragEnd={({ active, over }) => {
        if (over) moveSuperpin(String(active.id), String(over.id));
      }}
    >
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}
