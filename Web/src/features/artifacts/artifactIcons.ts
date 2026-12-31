import { CalendarDays, ChartColumn, ClipboardList, ListChecks, type LucideIcon, Map, PanelsTopLeft, SquareKanban, Table2 } from 'lucide-react'
import type { ArtifactIcon } from '@/model/artifacts/artifact'

/** What a Bot picks from for its artifact. */
export const artifactIcon: Record<ArtifactIcon, LucideIcon> = { page: PanelsTopLeft, board: SquareKanban, chart: ChartColumn, table: Table2, list: ListChecks, calendar: CalendarDays, form: ClipboardList, map: Map }
