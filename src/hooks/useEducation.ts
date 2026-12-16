import type { Assessment, Assignment, Attendance, SchoolEvent, SchoolProfile, Subject } from '@shared/records';
import { useMemo } from 'react';
import { useRecords } from './useRecords';

const EDUCATION_COLLECTIONS = ['schoolProfile', 'subject', 'assessment', 'assignment', 'attendance', 'schoolEvent'] as const;

export interface Education {
  loading: boolean;
  failed: boolean;
  refetch: () => void;
  /** The school profile of the latest academic year, if one was made. */
  profile?: SchoolProfile;
  subjects: Subject[];
  assessments: Assessment[];
  assignments: Assignment[];
  attendance: Attendance[];
  events: SchoolEvent[];
}

/** Everything about one child's school, from the records store. */
export const useEducation = (childId?: string): Education => {
  const q = useRecords(EDUCATION_COLLECTIONS, childId, !!childId);
  const d = q.data;
  return useMemo(() => {
    const profiles = [...(d?.schoolProfile ?? [])].sort((a, b) => b.academicYear.localeCompare(a.academicYear));
    return {
      loading: !!childId && q.isPending,
      failed: q.isError,
      refetch: () => void q.refetch(),
      profile: profiles[0],
      subjects: (d?.subject ?? []).filter((s) => !s.archived),
      assessments: d?.assessment ?? [],
      assignments: d?.assignment ?? [],
      attendance: d?.attendance ?? [],
      events: d?.schoolEvent ?? [],
    };
  }, [d, childId, q.isPending, q.isError, q.refetch]);
};
