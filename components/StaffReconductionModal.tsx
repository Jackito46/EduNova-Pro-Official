import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X, Users, Calendar, BookOpen, CheckCircle2, AlertTriangle,
  Clock, Search, RefreshCw, Loader2, ChevronDown, ChevronRight,
  Sparkles, ShieldCheck, UserCheck, UserMinus, ArrowRight, Coins, Building2, Check, Copy
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase, isValidUuid } from '../supabase';
import { StaffMember, UserProfile } from '../types';
import { useSchool } from '../contexts/SchoolContext';
import { formatStudentName } from '../utils/formatters';
import { getAcademicYearScope, sortAcademicYearsChronologically } from '../utils/academicYearScope';
import {
  fetchStaffYearRenewalState,
  persistStaffYearRenewalState,
  getContractDisplayInfo,
  isContractPermanent,
  isPrimaryTeachingRole,
  STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL,
  isTeacherScheduleOverlapDbError,
  tryScopeStaffAssignmentsTriggerToAcademicYear,
} from '../utils/staffReconduction';

interface StaffReconductionModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  initialSourceYearId?: string;
  initialTargetYearId?: string;
  onSuccess?: () => void;
}

type StaffActionChoice = 'renew' | 'pending' | 'deactivate';

interface CourseReconductionItem {
  source: any;
  targetClassId: string | null;
  targetClassName: string;
  status: 'ready' | 'duplicate' | 'teacher_conflict' | 'class_conflict' | 'class_missing';
  statusMessage: string;
}

const checkTimeOverlap = (s1?: string | null, e1?: string | null, s2?: string | null, e2?: string | null): boolean => {
  if (!s1 || !e1 || !s2 || !e2) return false;
  const start1 = String(s1).substring(0, 5);
  const end1 = String(e1).substring(0, 5);
  const start2 = String(s2).substring(0, 5);
  const end2 = String(e2).substring(0, 5);
  return start1 < end2 && start2 < end1;
};

export const StaffReconductionModal: React.FC<StaffReconductionModalProps> = ({
  isOpen,
  onClose,
  user,
  initialSourceYearId,
  initialTargetYearId,
  onSuccess,
}) => {
  const { school, campuses, currentCampusId, activeAcademicYear, selectedAcademicYear, refreshSchool } = useSchool();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [sourceYearId, setSourceYearId] = useState<string>('');
  const [targetYearId, setTargetYearId] = useState<string>('');

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [allAssignments, setAllAssignments] = useState<any[]>([]);
  const [allClasses, setAllClasses] = useState<any[]>([]);
  const [classSubjects, setClassSubjects] = useState<any[]>([]);
  const [schoolGlobalSettings, setSchoolGlobalSettings] = useState<any>(null);
  const [renewalState, setRenewalState] = useState<{
    renewedStaffIds: Set<string>;
    nonRenewedStaffIds: Set<string>;
  }>({ renewedStaffIds: new Set(), nonRenewedStaffIds: new Set() });

  const [filterTab, setFilterTab] = useState<'all' | 'permanent' | 'non_permanent' | 'with_courses' | 'renewed'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedStaffIds, setExpandedStaffIds] = useState<Set<string>>(new Set());

  // Per-staff choices: action ('renew' | 'pending' | 'deactivate') & carryOverCourses (boolean)
  const [staffDecisions, setStaffDecisions] = useState<
    Record<string, { action: StaffActionChoice; carryOverCourses: boolean }>
  >({});

  const [reconductionIssue, setReconductionIssue] = useState<{
    succeededCount: number;
    blockedCourses: Array<{
      staffName: string;
      subjectName: string;
      className: string;
      schedule: string;
      reason: string;
    }>;
    needsDbTriggerSqlFix: boolean;
    rpcAttemptMessage?: string;
  } | null>(null);
  const [sqlCopied, setSqlCopied] = useState(false);

  const isMultiCampus = Boolean(campuses && campuses.length > 1);
  const activeCampusId = isMultiCampus ? (user.campus_id || currentCampusId) : null;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  const loadData = useCallback(async () => {
    if (!isOpen || !user?.school_id) return;
    setLoading(true);
    try {
      let staffQuery = supabase
        .from('staff')
        .select('*')
        .eq('school_id', user.school_id)
        .neq('status', 'Licencié')
        .order('last_name', { ascending: true });

      let classesQuery = supabase
        .from('classes')
        .select('id, name, campus_id')
        .eq('school_id', user.school_id);

      if (activeCampusId && isValidUuid(activeCampusId)) {
        staffQuery = staffQuery.or(`campus_id.eq.${activeCampusId},campus_id.is.null`);
        classesQuery = classesQuery.eq('campus_id', activeCampusId);
      }

      const [yearsRes, staffRes, assignRes, classesRes, csRes, schoolRes] = await Promise.all([
        supabase.from('academic_years').select('*').eq('school_id', user.school_id),
        staffQuery,
        supabase.from('staff_assignments').select('*').eq('school_id', user.school_id),
        classesQuery,
        supabase
          .from('class_subjects')
          .select('id, class_id, subject_id, school_id')
          .or(`school_id.eq.${user.school_id},school_id.is.null`),
        supabase.from('schools').select('global_settings').eq('id', user.school_id).maybeSingle(),
      ]);

      const sortedYears = sortAcademicYearsChronologically(yearsRes.data || []);
      setAcademicYears(sortedYears);
      setStaffList((staffRes.data || []) as StaffMember[]);
      setAllAssignments(assignRes.data || []);
      setAllClasses(classesRes.data || []);
      setClassSubjects(csRes.data || []);
      setSchoolGlobalSettings(schoolRes.data?.global_settings || school?.global_settings || {});

      // Resolve default target & source academic years
      const resolvedTargetId =
        (initialTargetYearId && sortedYears.some((y) => y.id === initialTargetYearId) && initialTargetYearId) ||
        selectedAcademicYear?.id ||
        activeAcademicYear?.id ||
        sortedYears.find((y) => y.status === 'ACTIVE' || y.is_active)?.id ||
        sortedYears[sortedYears.length - 1]?.id ||
        '';

      let resolvedSourceId =
        (initialSourceYearId && sortedYears.some((y) => y.id === initialSourceYearId && y.id !== resolvedTargetId) && initialSourceYearId) ||
        '';

      if (!resolvedSourceId && resolvedTargetId) {
        const targetIdx = sortedYears.findIndex((y) => y.id === resolvedTargetId);
        if (targetIdx > 0) {
          resolvedSourceId = sortedYears[targetIdx - 1].id;
        } else {
          const otherPast = [...sortedYears]
            .reverse()
            .find((y) => y.id !== resolvedTargetId && (y.status === 'PAST' || y.status === 'ACTIVE' || y.is_active));
          resolvedSourceId = otherPast?.id || sortedYears.find((y) => y.id !== resolvedTargetId)?.id || '';
        }
      }

      setTargetYearId(resolvedTargetId);
      setSourceYearId(resolvedSourceId);
    } catch (err: any) {
      console.error('Erreur chargement module reconduction:', err);
      toast.error('Impossible de charger les données de reconduction.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, user?.school_id, activeCampusId, initialSourceYearId, initialTargetYearId, selectedAcademicYear?.id, activeAcademicYear?.id, school?.global_settings]);

  useEffect(() => {
    if (isOpen) {
      setReconductionIssue(null);
      setSqlCopied(false);
      loadData();
    }
  }, [isOpen, loadData]);

  const sourceYearObj = useMemo(
    () => academicYears.find((y) => y.id === sourceYearId) || null,
    [academicYears, sourceYearId]
  );
  const targetYearObj = useMemo(
    () => academicYears.find((y) => y.id === targetYearId) || null,
    [academicYears, targetYearId]
  );

  // Load persisted renewal state whenever targetYearId changes
  useEffect(() => {
    if (!isOpen || !user?.school_id || !targetYearId) return;
    let cancelled = false;
    fetchStaffYearRenewalState(user.school_id, targetYearId, schoolGlobalSettings).then((state) => {
      if (!cancelled) {
        setRenewalState(state);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.school_id, targetYearId, schoolGlobalSettings]);

  const sourceScope = useMemo(
    () => getAcademicYearScope(academicYears, sourceYearObj),
    [academicYears, sourceYearObj]
  );
  const targetScope = useMemo(
    () => getAcademicYearScope(academicYears, targetYearObj),
    [academicYears, targetYearObj]
  );

  const sourceYearAssignments = useMemo(() => {
    if (!sourceYearId) return [];
    return allAssignments.filter(
      (a) => a.academic_year_id === sourceYearId || (sourceScope.allowUntaggedLegacy && !a.academic_year_id)
    );
  }, [allAssignments, sourceYearId, sourceScope.allowUntaggedLegacy]);

  const targetYearAssignments = useMemo(() => {
    if (!targetYearId) return [];
    return allAssignments.filter(
      (a) => a.academic_year_id === targetYearId || (targetScope.allowUntaggedLegacy && !a.academic_year_id)
    );
  }, [allAssignments, targetYearId, targetScope.allowUntaggedLegacy]);

  // Analyze per-staff courses & readiness for targetYear
  const staffAnalysis = useMemo(() => {
    return staffList.map((member) => {
      const permanent = isContractPermanent(member);
      const memberSourceCourses = sourceYearAssignments.filter((a) => a.staff_id === member.id);
      const memberTargetCourses = targetYearAssignments.filter((a) => a.staff_id === member.id);

      const seenSourceTeacherSlots: Array<{
        day_of_week: string;
        start_time: string;
        end_time: string;
      }> = [];

      const courseItems: CourseReconductionItem[] = memberSourceCourses.map((src) => {
        const matchingClass =
          allClasses.find((c) => String(c.id) === String(src.class_id)) ||
          allClasses.find(
            (c) =>
              c.name?.trim().toLowerCase() === src.class_name?.trim().toLowerCase() &&
              (!member.campus_id || !c.campus_id || c.campus_id === member.campus_id)
          ) ||
          allClasses.find((c) => c.name?.trim().toLowerCase() === src.class_name?.trim().toLowerCase());

        const targetClassId = matchingClass?.id || null;
        const targetClassName = matchingClass?.name || src.class_name || 'Classe inconnue';
        const srcDayNorm = String(src.day_of_week || '').trim().toLowerCase();

        const isDuplicate = memberTargetCourses.some(
          (t) =>
            String(t.day_of_week || '').trim().toLowerCase() === srcDayNorm &&
            String(t.start_time || '').substring(0, 5) === String(src.start_time || '').substring(0, 5) &&
            ((targetClassId && String(t.class_id) === String(targetClassId)) ||
              t.class_name?.trim().toLowerCase() === targetClassName.trim().toLowerCase()) &&
            (String(t.subject_id) === String(src.subject_id) ||
              t.subject_name?.trim().toLowerCase() === src.subject_name?.trim().toLowerCase())
        );

        const hasTargetTeacherConflict = memberTargetCourses.some(
          (t) =>
            String(t.day_of_week || '').trim().toLowerCase() === srcDayNorm &&
            checkTimeOverlap(src.start_time, src.end_time, t.start_time, t.end_time)
        );

        const hasIntraSourceTeacherConflict = seenSourceTeacherSlots.some(
          (s) =>
            String(s.day_of_week || '').trim().toLowerCase() === srcDayNorm &&
            checkTimeOverlap(src.start_time, src.end_time, s.start_time, s.end_time)
        );

        const hasTeacherConflict = hasTargetTeacherConflict || hasIntraSourceTeacherConflict;

        const conflictingClassSlot = targetYearAssignments.find((t) => {
          if (t.staff_id === member.id) return false;
          if (String(t.day_of_week || '').trim().toLowerCase() !== srcDayNorm) return false;
          if (!checkTimeOverlap(src.start_time, src.end_time, t.start_time, t.end_time)) return false;
          if (targetClassId && t.class_id) return String(t.class_id) === String(targetClassId);
          return t.class_name?.trim().toLowerCase() === targetClassName.trim().toLowerCase();
        });

        let status: CourseReconductionItem['status'] = 'ready';
        let statusMessage = 'Prêt à être reconduit';

        if (!matchingClass) {
          status = 'class_missing';
          statusMessage = `Classe "${src.class_name}" introuvable`;
        } else if (isDuplicate) {
          status = 'duplicate';
          statusMessage = 'Déjà reconduit';
        } else if (hasTeacherConflict) {
          status = 'teacher_conflict';
          statusMessage = `Chevauchement horaire (${src.day_of_week} ${String(src.start_time).substring(0, 5)})`;
        } else if (conflictingClassSlot) {
          status = 'class_conflict';
          statusMessage = `Créneau déjà occupé en ${targetClassName}`;
        }

        if (status === 'ready') {
          seenSourceTeacherSlots.push({
            day_of_week: src.day_of_week,
            start_time: src.start_time,
            end_time: src.end_time,
          });
        }

        return {
          source: src,
          targetClassId,
          targetClassName,
          status,
          statusMessage,
        };
      });

      const readyCourses = courseItems.filter((c) => c.status === 'ready');
      const sourceHours = memberSourceCourses.reduce((sum, c) => sum + Number(c.duration_hours || 0), 0);
      const targetHours = memberTargetCourses.reduce((sum, c) => sum + Number(c.duration_hours || 0), 0);
      const readyHours = readyCourses.reduce((sum, c) => sum + Number(c.source.duration_hours || 0), 0);

      const estimatedCourseMonthly = readyCourses.reduce((sum, c) => {
        const rate = Number(c.source.hourly_rate) || (member.pay_type === 'Horaire' ? Number(member.amount || 0) : 0);
        return sum + Number(c.source.duration_hours || 0) * rate * 4;
      }, 0);

      const alreadyRenewedInTarget =
        renewalState.renewedStaffIds.has(member.id) ||
        memberTargetCourses.length > 0;

      const isExplicitlyNonRenewed = renewalState.nonRenewedStaffIds.has(member.id);

      return {
        member,
        isPermanent: permanent,
        isTeacher: isPrimaryTeachingRole(member.role) || memberSourceCourses.length > 0 || memberTargetCourses.length > 0,
        contractInfo: getContractDisplayInfo(member),
        courseItems,
        readyCourses,
        memberSourceCourses,
        memberTargetCourses,
        sourceHours,
        targetHours,
        readyHours,
        estimatedCourseMonthly,
        alreadyRenewedInTarget,
        isExplicitlyNonRenewed,
      };
    });
  }, [staffList, sourceYearAssignments, targetYearAssignments, allClasses, renewalState]);

  // Initialize smart defaults when staffAnalysis / targetYear / sourceYear changes
  useEffect(() => {
    if (!staffAnalysis.length) return;
    const next: Record<string, { action: StaffActionChoice; carryOverCourses: boolean }> = {};
    staffAnalysis.forEach((item) => {
      const { member, isPermanent, readyCourses, alreadyRenewedInTarget, isExplicitlyNonRenewed } = item;

      if (member.status === 'Inactif') {
        next[member.id] = { action: 'pending', carryOverCourses: false };
        return;
      }

      if (isExplicitlyNonRenewed && !alreadyRenewedInTarget) {
        next[member.id] = { action: 'pending', carryOverCourses: false };
        return;
      }

      if (isPermanent) {
        // Permanents auto-continue; carry over ready courses automatically if not yet assigned
        next[member.id] = {
          action: 'renew',
          carryOverCourses: readyCourses.length > 0,
        };
      } else {
        // Non-permanents require explicit decision unless already renewed/assigned in target year
        next[member.id] = {
          action: alreadyRenewedInTarget ? 'renew' : 'pending',
          carryOverCourses: alreadyRenewedInTarget && readyCourses.length > 0,
        };
      }
    });
    setStaffDecisions(next);
  }, [staffAnalysis, sourceYearId, targetYearId]);

  const setMemberDecision = (staffId: string, patch: Partial<{ action: StaffActionChoice; carryOverCourses: boolean }>) => {
    setStaffDecisions((prev) => {
      const current = prev[staffId] || { action: 'pending', carryOverCourses: false };
      const updated = { ...current, ...patch };
      if (updated.action !== 'renew') {
        updated.carryOverCourses = false;
      }
      return { ...prev, [staffId]: updated };
    });
  };

  const handleBulkSelectPermanentsWithCourses = () => {
    setStaffDecisions((prev) => {
      const next = { ...prev };
      staffAnalysis.forEach((item) => {
        if (item.isPermanent && item.member.status === 'Actif') {
          next[item.member.id] = {
            action: 'renew',
            carryOverCourses: item.readyCourses.length > 0,
          };
        }
      });
      return next;
    });
    toast.success('Tous les permanents et leurs cours prêts ont été sélectionnés.');
  };

  const handleBulkSelectNonPermanents = (includeCourses: boolean) => {
    setStaffDecisions((prev) => {
      const next = { ...prev };
      staffAnalysis.forEach((item) => {
        if (!item.isPermanent && item.member.status !== 'Licencié') {
          next[item.member.id] = {
            action: 'renew',
            carryOverCourses: includeCourses && item.readyCourses.length > 0,
          };
        }
      });
      return next;
    });
    toast.success('Tous les non-permanents ont été sélectionnés pour reconduction.');
  };

  const handleBulkDeselectNonPermanents = () => {
    setStaffDecisions((prev) => {
      const next = { ...prev };
      staffAnalysis.forEach((item) => {
        if (!item.isPermanent && !item.alreadyRenewedInTarget) {
          next[item.member.id] = { action: 'pending', carryOverCourses: false };
        }
      });
      return next;
    });
  };

  const counts = useMemo(() => {
    let total = staffAnalysis.length;
    let permanent = 0;
    let nonPermanent = 0;
    let withCourses = 0;
    let renewed = 0;

    staffAnalysis.forEach((item) => {
      if (item.isPermanent) permanent++;
      else nonPermanent++;
      if (item.courseItems.length > 0) withCourses++;
      if (item.alreadyRenewedInTarget) renewed++;
    });

    return { total, permanent, nonPermanent, withCourses, renewed };
  }, [staffAnalysis]);

  const filteredAnalysis = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return staffAnalysis.filter((item) => {
      if (filterTab === 'permanent' && !item.isPermanent) return false;
      if (filterTab === 'non_permanent' && item.isPermanent) return false;
      if (filterTab === 'with_courses' && item.courseItems.length === 0) return false;
      if (filterTab === 'renewed' && !item.alreadyRenewedInTarget) return false;

      if (q) {
        const fullName = formatStudentName(item.member.last_name, item.member.first_name).fullName.toLowerCase();
        const role = String(item.member.role || '').toLowerCase();
        if (!fullName.includes(q) && !role.includes(q)) return false;
      }
      return true;
    });
  }, [staffAnalysis, filterTab, searchTerm]);

  const summaryImpact = useMemo(() => {
    let renewedCount = 0;
    let nonPermanentRenewedCount = 0;
    let deactivatedCount = 0;
    let coursesToInsertCount = 0;
    let hoursToInsert = 0;
    let addedMonthlyImpact = 0;

    staffAnalysis.forEach((item) => {
      const dec = staffDecisions[item.member.id];
      if (!dec) return;
      if (dec.action === 'renew') {
        renewedCount++;
        if (!item.isPermanent) {
          nonPermanentRenewedCount++;
          if (item.member.pay_type === 'Fixe' && !item.alreadyRenewedInTarget) {
            addedMonthlyImpact += Number(item.member.amount || 0);
          }
        }
        if (dec.carryOverCourses && item.readyCourses.length > 0) {
          coursesToInsertCount += item.readyCourses.length;
          hoursToInsert += item.readyHours;
          addedMonthlyImpact += item.estimatedCourseMonthly;
        }
      } else if (dec.action === 'deactivate') {
        deactivatedCount++;
      }
    });

    return {
      renewedCount,
      nonPermanentRenewedCount,
      deactivatedCount,
      coursesToInsertCount,
      hoursToInsert,
      addedMonthlyImpact,
    };
  }, [staffAnalysis, staffDecisions]);

  const handleCopySqlFix = async () => {
    try {
      await navigator.clipboard.writeText(STAFF_ASSIGNMENTS_YEAR_TRIGGER_SQL);
      setSqlCopied(true);
      toast.success('Script SQL copié ! Exécutez-le dans Supabase SQL Editor puis cliquez sur Réessayer.');
      setTimeout(() => setSqlCopied(false), 4000);
    } catch {
      toast.error('Impossible de copier automatiquement. Utilisez le fichier sql/fix_staff_assignments_year_trigger.sql.');
    }
  };

  const handleExecuteReconduction = async () => {
    if (!user?.school_id || !targetYearId) {
      toast.error('Veuillez sélectionner une année cible valide.');
      return;
    }

    setSubmitting(true);
    setReconductionIssue(null);
    try {
      const renewedStaffIds: string[] = [];
      const nonRenewedStaffIds: string[] = [];
      const staffIdsToActivate: string[] = [];
      const staffIdsToDeactivate: string[] = [];
      const assignmentEntries: Array<{
        payload: any;
        meta: {
          staffName: string;
          subjectName: string;
          className: string;
          schedule: string;
        };
      }> = [];
      const occupiedClassSlots: Array<{
        class_id: string | null;
        class_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
      }> = targetYearAssignments.map((a) => ({
        class_id: a.class_id || null,
        class_name: a.class_name || '',
        day_of_week: a.day_of_week,
        start_time: a.start_time,
        end_time: a.end_time,
      }));
      const occupiedTeacherSlots: Array<{
        staff_id: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
      }> = targetYearAssignments.map((a) => ({
        staff_id: a.staff_id,
        day_of_week: a.day_of_week,
        start_time: a.start_time,
        end_time: a.end_time,
      }));

      let skippedIntraBatchConflicts = 0;

      staffAnalysis.forEach((item) => {
        const dec = staffDecisions[item.member.id];
        if (!dec) return;

        if (dec.action === 'renew') {
          renewedStaffIds.push(item.member.id);
          if (item.member.status === 'Inactif') {
            staffIdsToActivate.push(item.member.id);
          }

          if (dec.carryOverCourses && item.readyCourses.length > 0) {
            const staffFullName = formatStudentName(item.member.last_name, item.member.first_name).fullName;

            item.readyCourses.forEach((c) => {
              const src = c.source;
              const srcDayNorm = String(src.day_of_week || '').trim().toLowerCase();

              // Guard against two teachers in the same batch claiming the exact same class slot
              const collidesClassInBatch = occupiedClassSlots.some((slot) => {
                if (String(slot.day_of_week || '').trim().toLowerCase() !== srcDayNorm) return false;
                if (!checkTimeOverlap(src.start_time, src.end_time, slot.start_time, slot.end_time)) return false;
                if (c.targetClassId && slot.class_id) return String(c.targetClassId) === String(slot.class_id);
                return slot.class_name.trim().toLowerCase() === c.targetClassName.trim().toLowerCase();
              });

              // Guard against the same teacher having overlapping slots within this batch
              const collidesTeacherInBatch = occupiedTeacherSlots.some(
                (slot) =>
                  slot.staff_id === item.member.id &&
                  String(slot.day_of_week || '').trim().toLowerCase() === srcDayNorm &&
                  checkTimeOverlap(src.start_time, src.end_time, slot.start_time, slot.end_time)
              );

              if (collidesClassInBatch || collidesTeacherInBatch) {
                skippedIntraBatchConflicts++;
                return;
              }

              occupiedClassSlots.push({
                class_id: c.targetClassId,
                class_name: c.targetClassName,
                day_of_week: src.day_of_week,
                start_time: src.start_time,
                end_time: src.end_time,
              });
              occupiedTeacherSlots.push({
                staff_id: item.member.id,
                day_of_week: src.day_of_week,
                start_time: src.start_time,
                end_time: src.end_time,
              });

              const startFormatted =
                String(src.start_time || '').length === 5 ? `${src.start_time}:00` : src.start_time;
              const endFormatted =
                String(src.end_time || '').length === 5 ? `${src.end_time}:00` : src.end_time;

              assignmentEntries.push({
                payload: {
                  staff_id: item.member.id,
                  school_id: user.school_id,
                  academic_year_id: targetYearId,
                  subject_id: src.subject_id || null,
                  class_id: c.targetClassId || null,
                  subject_name: src.subject_name,
                  class_name: c.targetClassName,
                  day_of_week: src.day_of_week,
                  start_time: startFormatted,
                  end_time: endFormatted,
                  duration_hours: src.duration_hours,
                  hourly_rate:
                    Number(src.hourly_rate) ||
                    (item.member.pay_type === 'Horaire' ? Number(item.member.amount || 0) : 0),
                },
                meta: {
                  staffName: staffFullName,
                  subjectName: src.subject_name || 'Matière',
                  className: c.targetClassName,
                  schedule: `${src.day_of_week} ${String(src.start_time || '').substring(0, 5)}-${String(src.end_time || '').substring(0, 5)}`,
                },
              });
            });
          }
        } else if (dec.action === 'deactivate') {
          nonRenewedStaffIds.push(item.member.id);
          if (item.member.status !== 'Inactif') {
            staffIdsToDeactivate.push(item.member.id);
          }
        } else if (!item.isPermanent && !item.alreadyRenewedInTarget) {
          nonRenewedStaffIds.push(item.member.id);
        }
      });

      const assignmentsToInsert = assignmentEntries.map((e) => e.payload);
      let succeededAssignments: any[] = [];
      const blockedCourses: Array<{
        staffName: string;
        subjectName: string;
        className: string;
        schedule: string;
        reason: string;
      }> = [];
      let needsDbTriggerSqlFix = false;
      let rpcAttemptMessage = '';

      // 1. Insert reconducted course assignments (with automatic year-scoped trigger repair + row-by-row resilience)
      if (assignmentsToInsert.length > 0) {
        const { error: insertErr } = await supabase.from('staff_assignments').insert(assignmentsToInsert);

        if (!insertErr) {
          succeededAssignments = assignmentsToInsert;
        } else if (isTeacherScheduleOverlapDbError(insertErr)) {
          const repairRes = await tryScopeStaffAssignmentsTriggerToAcademicYear();
          if (repairRes.repaired) {
            const { error: retryErr } = await supabase.from('staff_assignments').insert(assignmentsToInsert);
            if (!retryErr) {
              succeededAssignments = assignmentsToInsert;
            } else if (!isTeacherScheduleOverlapDbError(retryErr)) {
              throw retryErr;
            }
          } else {
            needsDbTriggerSqlFix = true;
            rpcAttemptMessage = repairRes.error || '';
          }

          // If batch still failed (RPC denied/unavailable or partial slot collision), insert row-by-row so valid courses go through
          if (succeededAssignments.length === 0) {
            for (const entry of assignmentEntries) {
              const { error: rowErr } = await supabase.from('staff_assignments').insert(entry.payload);
              if (!rowErr) {
                succeededAssignments.push(entry.payload);
              } else {
                if (isTeacherScheduleOverlapDbError(rowErr) && !repairRes.repaired) {
                  needsDbTriggerSqlFix = true;
                }
                blockedCourses.push({
                  ...entry.meta,
                  reason: rowErr.message || 'Créneau bloqué par la base de données',
                });
              }
            }
          }
        } else {
          throw insertErr;
        }

        // Auto-link any missing class_subjects entries for succeeded inserts
        if (succeededAssignments.length > 0) {
          try {
            const linksToCreate: Array<{ school_id: string; class_id: string; subject_id: string }> = [];
            succeededAssignments.forEach((a) => {
              if (!a.class_id || !a.subject_id) return;
              const existsInDb = classSubjects.some(
                (cs) => String(cs.class_id) === String(a.class_id) && String(cs.subject_id) === String(a.subject_id)
              );
              const existsInBatch = linksToCreate.some(
                (l) => String(l.class_id) === String(a.class_id) && String(l.subject_id) === String(a.subject_id)
              );
              if (!existsInDb && !existsInBatch) {
                linksToCreate.push({
                  school_id: user.school_id!,
                  class_id: a.class_id,
                  subject_id: a.subject_id,
                });
              }
            });
            if (linksToCreate.length > 0) {
              await supabase.from('class_subjects').insert(linksToCreate);
            }
          } catch (csErr) {
            console.warn('Auto-link class_subjects during reconduction:', csErr);
          }
        }
      }

      // 2. Reactivate any previously inactive staff chosen for renewal
      if (staffIdsToActivate.length > 0) {
        await supabase
          .from('staff')
          .update({ status: 'Actif' })
          .in('id', staffIdsToActivate)
          .eq('school_id', user.school_id);
      }

      // 3. Mark explicitly non-renewed staff as 'Inactif' (preserving all closed-year history!)
      if (staffIdsToDeactivate.length > 0) {
        await supabase
          .from('staff')
          .update({ status: 'Inactif' })
          .in('id', staffIdsToDeactivate)
          .eq('school_id', user.school_id);
      }

      // 4. Persist renewal decision state + audit log + cache invalidation
      await persistStaffYearRenewalState({
        schoolId: user.school_id,
        userId: user.id,
        targetYearId,
        targetYearLabel: targetYearObj?.label || '',
        sourceYearId: sourceYearId || undefined,
        sourceYearLabel: sourceYearObj?.label || undefined,
        renewedStaffIds,
        nonRenewedStaffIds,
        assignmentsCreated: succeededAssignments.length,
        deactivatedStaffIds: staffIdsToDeactivate,
        existingGlobalSettings: schoolGlobalSettings,
      });

      if (refreshSchool) {
        await refreshSchool();
      }

      if (blockedCourses.length > 0) {
        await loadData();
        setReconductionIssue({
          succeededCount: succeededAssignments.length,
          blockedCourses,
          needsDbTriggerSqlFix,
          rpcAttemptMessage,
        });
        if (onSuccess) onSuccess();
        toast.warning(
          succeededAssignments.length > 0
            ? `${succeededAssignments.length} cours reconduit(s), mais ${blockedCourses.length} cours bloqué(s) par le déclencheur horaire.`
            : `${blockedCourses.length} cours bloqué(s) : le déclencheur SQL des horaires doit être isolé par année académique.`
        );
        return;
      }

      const parts: string[] = [];
      if (succeededAssignments.length > 0) {
        parts.push(`${succeededAssignments.length} cours reconduit(s)`);
      }
      if (summaryImpact.nonPermanentRenewedCount > 0) {
        parts.push(`${summaryImpact.nonPermanentRenewedCount} non-permanent(s) reconduit(s)`);
      }
      if (staffIdsToDeactivate.length > 0) {
        parts.push(`${staffIdsToDeactivate.length} fin(s) de contrat enregistrée(s)`);
      }
      if (skippedIntraBatchConflicts > 0) {
        parts.push(`${skippedIntraBatchConflicts} créneau(x) en conflit ignoré(s)`);
      }

      toast.success(
        parts.length > 0
          ? `Reconduction validée (${targetYearObj?.label}) : ${parts.join(' • ')}.`
          : `État du personnel synchronisé pour ${targetYearObj?.label}.`
      );

      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Erreur exécution reconduction:', err);
      toast.error(err?.message || 'Erreur lors de la reconduction du personnel.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm z-[10050] flex items-center justify-center p-2.5 sm:p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="bg-white rounded-2xl sm:rounded-3xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 px-4 py-3.5 sm:px-6 sm:py-4 text-white flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 flex items-center justify-center shrink-0">
              <RefreshCw size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black tracking-tight text-white">
                  Reconduction du Personnel & des Cours
                </h3>
                {isMultiCampus && activeCampusId && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-indigo-200 border border-white/15">
                    <Building2 size={10} />
                    {campuses?.find((c) => c.id === activeCampusId)?.name || 'Annexe'}
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 font-medium mt-0.5">
                Reconduisez vos enseignants et leurs emplois du temps tout en confirmant les contrats non-permanents.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Year Selectors & Quick Batch Controls */}
        <div className="px-4 py-3 sm:px-6 bg-slate-50 border-b border-slate-200/80 space-y-3 shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-11 gap-2.5 items-center">
            <div className="md:col-span-5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                Année / Session Source (Historique)
              </label>
              <select
                value={sourceYearId}
                onChange={(e) => setSourceYearId(e.target.value)}
                disabled={loading || submitting}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-indigo-500"
              >
                {academicYears
                  .filter((y) => y.id !== targetYearId)
                  .map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label} {y.status === 'PAST' ? '(Clôturée)' : y.is_active || y.status === 'ACTIVE' ? '(Active)' : ''}
                    </option>
                  ))}
              </select>
            </div>

            <div className="hidden md:flex md:col-span-1 items-center justify-center pt-4 text-indigo-500">
              <ArrowRight size={18} />
            </div>

            <div className="md:col-span-5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 block mb-1">
                Année / Session Cible (Destination)
              </label>
              <select
                value={targetYearId}
                onChange={(e) => setTargetYearId(e.target.value)}
                disabled={loading || submitting}
                className="w-full px-3 py-2 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-950 outline-none focus:border-indigo-600"
              >
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label} {y.is_active || y.status === 'ACTIVE' ? '(Active)' : y.status === 'FUTURE' ? '(En préparation)' : y.status === 'PAST' ? '(Archivée)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Filters & Batch Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {[
                { key: 'all', label: `Tous (${counts.total})` },
                { key: 'permanent', label: `Permanents (${counts.permanent})` },
                { key: 'non_permanent', label: `Non-Permanents (${counts.nonPermanent})` },
                { key: 'with_courses', label: `Avec cours (${counts.withCourses})` },
                { key: 'renewed', label: `Déjà reconduits (${counts.renewed})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilterTab(tab.key as any)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    filterTab === tab.key
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrer par nom ou poste..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>

              <button
                type="button"
                onClick={handleBulkSelectPermanentsWithCourses}
                disabled={loading || submitting}
                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                + Permanents & Cours
              </button>
              <button
                type="button"
                onClick={() => handleBulkSelectNonPermanents(true)}
                disabled={loading || submitting}
                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                + Tous Non-Permanents
              </button>
              <button
                type="button"
                onClick={handleBulkDeselectNonPermanents}
                disabled={loading || submitting}
                className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Vider Non-Permanents
              </button>
            </div>
          </div>
        </div>

        {/* Body List */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-2.5 bg-slate-50/40">
          {reconductionIssue && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                    <AlertTriangle size={16} />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-xs sm:text-sm font-black text-amber-950">
                      {reconductionIssue.succeededCount > 0
                        ? `${reconductionIssue.succeededCount} cours reconduit(s), ${reconductionIssue.blockedCourses.length} cours bloqué(s)`
                        : `${reconductionIssue.blockedCourses.length} cours bloqué(s) par une règle horaire inter-années`}
                    </h4>
                    <p className="text-[11px] sm:text-xs text-amber-900/90 leading-relaxed">
                      {reconductionIssue.needsDbTriggerSqlFix
                        ? "Votre base PostgreSQL vérifie encore les chevauchements d'horaires sur toutes les années confondues au lieu de les isoler par année académique. Copiez et exécutez ce correctif dans Supabase SQL Editor, puis relancez la reconduction des cours restants."
                        : "Les créneaux ci-dessous entrent en conflit avec un cours déjà enregistré pour l'année cible."}
                    </p>
                  </div>
                </div>

                {reconductionIssue.needsDbTriggerSqlFix && (
                  <button
                    type="button"
                    onClick={handleCopySqlFix}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer shadow-xs transition-colors"
                  >
                    {sqlCopied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                    <span>{sqlCopied ? 'SQL copié !' : 'Copier le correctif SQL'}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                {reconductionIssue.blockedCourses.map((b, i) => (
                  <div
                    key={`${b.staffName}-${b.schedule}-${i}`}
                    className="bg-white/90 border border-amber-200/80 rounded-xl px-3 py-2 text-[11px]"
                  >
                    <p className="font-bold text-slate-900 truncate">
                      {b.staffName} • <span className="text-indigo-700">{b.subjectName}</span>
                    </p>
                    <p className="text-slate-600 font-medium">
                      {b.className} — {b.schedule}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="animate-spin text-indigo-600" size={32} />
              <p className="text-xs font-bold">Analyse des contrats et des emplois du temps...</p>
            </div>
          ) : academicYears.length < 2 ? (
            <div className="py-14 text-center space-y-2 bg-white rounded-2xl border border-slate-200 p-6">
              <Calendar size={32} className="mx-auto text-slate-400" />
              <p className="text-sm font-bold text-slate-800">Une seule année académique configurée</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Créez ou préparez une nouvelle année académique dans Configuration &rarr; Sessions pour reconduire vos collaborateurs et leurs cours.
              </p>
            </div>
          ) : filteredAnalysis.length === 0 ? (
            <div className="py-12 text-center bg-white rounded-2xl border border-slate-200 p-6">
              <Users size={28} className="mx-auto text-slate-400 mb-2" />
              <p className="text-sm font-bold text-slate-800">Aucun collaborateur dans ce filtre</p>
              <p className="text-xs text-slate-500 mt-1">Modifiez votre recherche ou changez d'onglet ci-dessus.</p>
            </div>
          ) : (
            filteredAnalysis.map((item) => {
              const { member, isPermanent, contractInfo, courseItems, readyCourses, sourceHours, targetHours, alreadyRenewedInTarget } = item;
              const dec = staffDecisions[member.id] || { action: 'pending', carryOverCourses: false };
              const isExpanded = expandedStaffIds.has(member.id);
              const fullName = formatStudentName(member.last_name, member.first_name).fullName;

              return (
                <div
                  key={member.id}
                  className={`bg-white rounded-2xl border transition-all overflow-hidden ${
                    dec.action === 'renew'
                      ? 'border-indigo-200 shadow-2xs'
                      : dec.action === 'deactivate'
                      ? 'border-rose-200 bg-rose-50/20'
                      : 'border-slate-200/90'
                  }`}
                >
                  <div className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Left: Identity + Contract + Course metrics */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                          isPermanent
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {member.first_name?.charAt(0)}
                        {member.last_name?.charAt(0)}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-xs sm:text-sm font-black text-slate-900 truncate">
                            {fullName}
                          </h4>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${contractInfo.badgeClass}`}>
                            {contractInfo.shortLabel}
                          </span>
                          {member.status !== 'Actif' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              Statut actuel : {member.status}
                            </span>
                          )}
                          {alreadyRenewedInTarget && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              <CheckCircle2 size={10} /> Reconduit en {targetYearObj?.label}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-medium">
                          <span className="font-bold text-slate-700">{member.role}</span>
                          <span>•</span>
                          <span className="font-mono font-bold text-slate-700">
                            {Number(member.amount || 0).toLocaleString()} HTG / {member.pay_type === 'Horaire' ? 'h' : 'mois'}
                          </span>
                          {courseItems.length > 0 && (
                            <>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1 text-indigo-700 font-bold">
                                <BookOpen size={11} />
                                {courseItems.length} cours ({sourceHours}h/sem) en {sourceYearObj?.label || 'source'}
                              </span>
                            </>
                          )}
                          {targetHours > 0 && (
                            <>
                              <span>•</span>
                              <span className="text-emerald-700 font-bold">
                                {item.memberTargetCourses.length} cours déjà en {targetYearObj?.label} ({targetHours}h/sem)
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Decisions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {/* Action choice pills */}
                      <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setMemberDecision(member.id, {
                              action: 'renew',
                              carryOverCourses: readyCourses.length > 0,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                            dec.action === 'renew'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <UserCheck size={12} />
                          <span>{isPermanent ? 'Maintenir / Reconduire' : 'Reconduire'}</span>
                        </button>

                        {!isPermanent && (
                          <button
                            type="button"
                            onClick={() => setMemberDecision(member.id, { action: 'pending', carryOverCourses: false })}
                            className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                              dec.action === 'pending'
                                ? 'bg-amber-500 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            En attente
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setMemberDecision(member.id, { action: 'deactivate', carryOverCourses: false })}
                          className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                            dec.action === 'deactivate'
                              ? 'bg-rose-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-rose-700'
                          }`}
                          title="Clôturer le contrat pour la nouvelle année (statut Inactif sans perte d'historique)"
                        >
                          <UserMinus size={12} />
                          <span>Fin contrat</span>
                        </button>
                      </div>

                      {/* Course Carry-Over Toggle when Renewing and ready courses exist */}
                      {dec.action === 'renew' && courseItems.length > 0 && (
                        <button
                          type="button"
                          disabled={readyCourses.length === 0}
                          onClick={() =>
                            setMemberDecision(member.id, { carryOverCourses: !dec.carryOverCourses })
                          }
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            dec.carryOverCourses && readyCourses.length > 0
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                              dec.carryOverCourses && readyCourses.length > 0
                                ? 'bg-white text-indigo-600 border-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {dec.carryOverCourses && readyCourses.length > 0 && <Check size={10} className="stroke-[3]" />}
                          </span>
                          <span>
                            {readyCourses.length > 0
                              ? `Reconduire ${readyCourses.length} cours`
                              : 'Aucun cours prêt'}
                          </span>
                        </button>
                      )}

                      {/* Expand course preview */}
                      {courseItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedStaffIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(member.id)) next.delete(member.id);
                              else next.add(member.id);
                              return next;
                            })
                          }
                          className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                          title="Voir le détail des cours"
                        >
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Course List */}
                  {isExpanded && courseItems.length > 0 && (
                    <div className="px-4 pb-3.5 pt-2 bg-slate-50/80 border-t border-slate-100 space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Détail des cours enseignés en {sourceYearObj?.label}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {courseItems.map((c, idx) => (
                          <div
                            key={`${c.source.id || idx}`}
                            className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate">
                                {c.source.subject_name} • <span className="text-indigo-700">{c.targetClassName}</span>
                              </p>
                              <p className="text-[10px] text-slate-500 font-medium flex items-center gap-1.5">
                                <Clock size={10} />
                                {c.source.day_of_week} {String(c.source.start_time || '').substring(0, 5)}-
                                {String(c.source.end_time || '').substring(0, 5)} ({c.source.duration_hours}h)
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold shrink-0 ${
                                c.status === 'ready'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : c.status === 'duplicate'
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                              title={c.statusMessage}
                            >
                              {c.status === 'ready'
                                ? 'Prêt'
                                : c.status === 'duplicate'
                                ? 'Déjà présent'
                                : c.status === 'class_missing'
                                ? 'Classe absente'
                                : 'Conflit horaire'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Impact & Confirm */}
        <div className="px-4 py-3.5 sm:px-6 bg-white border-t border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-xl font-bold">
              <BookOpen size={13} />
              <span>
                {summaryImpact.coursesToInsertCount} cours à reconduire ({summaryImpact.hoursToInsert}h/sem)
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl font-bold">
              <UserCheck size={13} />
              <span>{summaryImpact.nonPermanentRenewedCount} non-permanent(s) reconduit(s)</span>
            </div>
            {summaryImpact.deactivatedCount > 0 && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 text-rose-800 border border-rose-200 rounded-xl font-bold">
                <UserMinus size={13} />
                <span>{summaryImpact.deactivatedCount} fin(s) de contrat</span>
              </div>
            )}
            {summaryImpact.addedMonthlyImpact > 0 && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl font-bold font-mono">
                <Coins size={13} />
                <span>+ {summaryImpact.addedMonthlyImpact.toLocaleString()} HTG/mois</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={loading || submitting || !targetYearId || academicYears.length < 1}
              onClick={handleExecuteReconduction}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-md shadow-indigo-600/20 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer active:scale-95"
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
              <span>
                Valider la Reconduction ({targetYearObj?.label || 'Cible'})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StaffReconductionModal;
