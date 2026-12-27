
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { 
  BookOpen, Calendar, Clock, Plus, Trash2, ArrowLeft, Save, 
  AlertCircle, CheckCircle2, TrendingUp, Edit2,
  Loader2, Layers, X, ShieldCheck, ChevronDown, RefreshCw,
  AlertTriangle, ArrowRight, Filter, CheckSquare, Square,
  Building2, Sparkles, Copy, ArrowRightLeft, Database, Info
} from 'lucide-react';
import { supabase, isValidUuid } from '../supabase';
import { StaffMember, StaffAssignment, UserProfile, SchoolType } from '../types';
import { AuditLogger } from '../utils/auditLogger';
import { formatStudentName } from '../utils/formatters';
import { useSchool } from '../contexts/SchoolContext';
import { toast } from 'sonner';
import Modal from './Modal';
import { ClassSelectorPill, ClassSelectorItem } from './ClassSelectorPill';
import { SubjectSelectorPill, SubjectSelectorItem } from './SubjectSelectorPill';
import { AcademicSessionPill } from './AcademicSessionPill';
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';
import { invalidateSchoolAcademicCaches } from '../utils/academicYearScope';
import {
  isTeacherScheduleOverlapDbError,
  tryScopeStaffAssignmentsTriggerToAcademicYear,
} from '../utils/staffReconduction';

export interface AssignmentConflict {
  type: 'teacher' | 'class' | 'time_order' | 'duration' | 'validation';
  title: string;
  message: string;
  recommendation?: string;
  suggestedStart?: string;
  suggestedEnd?: string;
  suggestedDay?: string;
  details?: {
    teacherName?: string;
    className?: string;
    subjectName?: string;
    day?: string;
    startTime?: string;
    endTime?: string;
  };
}

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const DAYS_WITH_SUNDAY = [...DAYS, 'Dimanche'];
const DAYS_SHORT: Record<string, string> = {
  'Lundi': 'Lun',
  'Mardi': 'Mar',
  'Mercredi': 'Mer',
  'Jeudi': 'Jeu',
  'Vendredi': 'Ven',
  'Samedi': 'Sam',
  'Dimanche': 'Dim'
};

const QUICK_TIME_SLOTS = [
  { label: '08h - 10h', start: '08:00', end: '10:00' },
  { label: '10h - 12h', start: '10:00', end: '12:00' },
  { label: '13h - 15h', start: '13:00', end: '15:00' },
  { label: '15h - 17h', start: '15:00', end: '17:00' },
  { label: '08h - 12h (4h)', start: '08:00', end: '12:00' },
  { label: '13h - 17h (4h)', start: '13:00', end: '17:00' },
];

const timeToMinutesHelper = (t: string): number => {
  if (!t) return -1;
  const parts = t.trim().split(':');
  if (parts.length < 2) return -1;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return -1;
  return h * 60 + m;
};

const checkSlotOverlap = (s1: string, e1: string, s2: string, e2: string): boolean => {
  const start1 = timeToMinutesHelper(s1);
  const end1 = timeToMinutesHelper(e1);
  const start2 = timeToMinutesHelper(s2);
  const end2 = timeToMinutesHelper(e2);
  if (start1 === -1 || end1 === -1 || start2 === -1 || end2 === -1) return false;
  return (start1 < end2 && start2 < end1);
};

/**
 * Calcule automatiquement le premier créneau standard libre pour cet enseignant
 * afin d'éviter de préremplir un horaire déjà occupé dès le chargement du formulaire.
 */
export const findFirstAvailableSlot = (
  existingAssignments: StaffAssignment[],
  preferredDay = 'Lundi',
  allowedDays: string[] = DAYS
) => {
  const safeDays = allowedDays.length > 0 ? allowedDays : DAYS;
  const safePreferred = safeDays.includes(preferredDay) ? preferredDay : safeDays[0];
  const orderedDays = [safePreferred, ...safeDays.filter(d => d !== safePreferred)];
  const standardSlots = [
    { start: '08:00', end: '10:00' },
    { start: '10:00', end: '12:00' },
    { start: '13:00', end: '15:00' },
    { start: '15:00', end: '17:00' }
  ];

  for (const day of orderedDays) {
    const dayAssignments = (existingAssignments || []).filter(a => a.day_of_week === day && a.start_time && a.end_time);
    for (const slot of standardSlots) {
      const hasConflict = dayAssignments.some(a => 
        checkSlotOverlap(slot.start, slot.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5))
      );
      if (!hasConflict) {
        return { day, start: slot.start, end: slot.end };
      }
    }
  }

  return { day: safeDays[0], start: '08:00', end: '10:00' };
};

/**
 * Fonction de validation du service d'importation :
 * Vérifie l'appartenance à la 'school_id' du tenant courant pour chaque enregistrement de cours.
 */
export const validateCourseSchoolTenant = (
  courseRecord: { school_id?: string | null; [key: string]: any },
  expectedSchoolId?: string | null
): { isValid: boolean; reason?: string } => {
  if (!expectedSchoolId) {
    return {
      isValid: false,
      reason: "Identifiant d'établissement (school_id) du tenant courant non défini."
    };
  }
  if (courseRecord.school_id && String(courseRecord.school_id) !== String(expectedSchoolId)) {
    return {
      isValid: false,
      reason: `Violation multi-tenant : Le cours appartient à un autre établissement (${courseRecord.school_id}).`
    };
  }
  return { isValid: true };
};

interface StaffAssignmentViewProps {
  user: UserProfile;
}

const StaffAssignmentView: React.FC<StaffAssignmentViewProps> = ({ user }) => {
  const { id: staffId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { terminology, currentCampusId, school, campuses } = useSchool();

  const isUniversity = (school?.school_type as any) === SchoolType.UNIVERSITY || (school?.school_type as any) === 'UNIVERSITY';
  const isProfessional = (school?.school_type as any) === SchoolType.PROFESSIONAL || (school?.school_type as any) === 'PROFESSIONAL';
  const allowsSunday = isUniversity || isProfessional;
  const activeDays = useMemo(() => (allowsSunday ? DAYS_WITH_SUNDAY : DAYS), [allowsSunday]);

  const schoolTypeLabel = isUniversity ? 'Universitaire' : isProfessional ? 'Professionnel' : 'Classique';
  const sessionUnitPlural = isUniversity ? 'Unités d\'Enseignement' : isProfessional ? 'Modules' : 'Cours';
  const sessionUnitNew = isUniversity ? 'Assigner une UE' : isProfessional ? 'Assigner un module' : 'Assigner un nouveau cours';

  const campusNameById = useMemo(() => {
    const map = new Map<string, string>();
    (campuses || []).forEach(c => {
      if (c?.id && c?.name) map.set(c.id, c.name);
    });
    return map;
  }, [campuses]);

  const [staff, setStaff] = useState<StaffMember | null>(null);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [allSchoolAssignments, setAllSchoolAssignments] = useState<any[]>([]);
  const [allClasses, setAllClasses] = useState<any[]>([]);
  const [availableClasses, setAvailableClasses] = useState<any[]>([]);
  const [availableSubjects, setAvailableSubjects] = useState<any[]>([]);
  const [classSubjects, setClassSubjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [activeYearId, setActiveYearId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [formError, setFormError] = useState<{title: string, message: string} | null>(null);
  const [pendingYearSwitchId, setPendingYearSwitchId] = useState<string | null>(null);
  
  // Multi-Tenant & Academic Years / Session State
  const [allAcademicYears, setAllAcademicYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string | null>(null);

  const [hasPreviousCourses, setHasPreviousCourses] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [sourceYearId, setSourceYearId] = useState<string>('');
  const [sourceAssignments, setSourceAssignments] = useState<any[]>([]);
  const [selectedImportIds, setSelectedImportIds] = useState<string[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importAnalysis, setImportAnalysis] = useState<Array<{
    source: any;
    targetClassId: string | null;
    status: 'ready' | 'duplicate' | 'time_conflict' | 'class_missing' | 'invalid_tenant' | 'invalid_day';
    statusMessage: string;
  }>>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [allowAllSubjects, setAllowAllSubjects] = useState(false);
  const [slotTouched, setSlotTouched] = useState(false);
  const [newAssignment, setNewAssignment] = useState({
    subject_id: '',
    class_id: '',
    day: 'Lundi',
    start: '08:00',
    end: '10:00',
    hourly_rate: ''
  });

  // Si l'établissement est Classique et que le jour sélectionné est Dimanche (hors édition d'une archive), revenir à Lundi
  useEffect(() => {
    if (!allowsSunday && !editingId && newAssignment.day === 'Dimanche') {
      setNewAssignment(prev => ({ ...prev, day: 'Lundi' }));
    }
  }, [allowsSunday, editingId, newAssignment.day]);

  const activeCampusLabel = useMemo(() => {
    if (!campuses || campuses.length <= 1) return null;
    if (currentCampusId && campusNameById.has(currentCampusId)) {
      return campusNameById.get(currentCampusId)!;
    }
    if (staff?.campus_id && campusNameById.has(staff.campus_id)) {
      return campusNameById.get(staff.campus_id)!;
    }
    return null;
  }, [campuses, currentCampusId, campusNameById, staff?.campus_id]);

  const initModule = useCallback(async () => {
    if (!staffId || !user?.school_id) return;
    setLoading(true);
    setDataLoadError(null);
    try {
      // 1. Charger toutes les années académiques/sessions pour cet établissement (Multi-Tenant)
      const { data: yearsData, error: yearsErr } = await supabase
        .from('academic_years')
        .select('*')
        .eq('school_id', user.school_id)
        .order('start_date', { ascending: false });

      if (yearsErr) throw yearsErr;

      const yearsList = yearsData || [];
      setAllAcademicYears(yearsList);

      // Déterminer l'année cible par défaut
      let targetYearId = selectedYearId;
      if (!targetYearId || !yearsList.some(y => y.id === targetYearId)) {
        const activeYearObj = yearsList.find(y => y.status === 'ACTIVE' || y.is_active === true);
        const prepYearObj = yearsList.find(y => y.status === 'FUTURE' || y.status === 'PREPARATION');
        targetYearId = activeYearObj?.id || prepYearObj?.id || yearsList[0]?.id || null;
        setSelectedYearId(targetYearId);
      }
      setActiveYearId(targetYearId);

      // 2. Charger les assignations du professeur pour l'année cible
      let assignmentsRes;
      try {
        let finalQuery = supabase
          .from('staff_assignments')
          .select('*')
          .eq('staff_id', staffId)
          .eq('school_id', user.school_id);

        if (targetYearId) {
          const targetYearObj = yearsList.find(y => y.id === targetYearId);
          const isTargetActive = targetYearObj?.is_active || targetYearObj?.status === 'ACTIVE';
          if (isTargetActive) {
            finalQuery = finalQuery.or(`academic_year_id.eq.${targetYearId},academic_year_id.is.null`);
          } else {
            finalQuery = finalQuery.eq('academic_year_id', targetYearId);
          }
        }

        const { data, error } = await finalQuery;
        
        if (error && error.code === '42703') {
          console.warn("Colonne academic_year_id absente dans staff_assignments, fallback...");
          const fallback = await supabase
            .from('staff_assignments')
            .select('*')
            .eq('staff_id', staffId)
            .eq('school_id', user.school_id);
          assignmentsRes = fallback;
        } else {
          assignmentsRes = { data, error };
        }
      } catch (e) {
        assignmentsRes = await supabase
          .from('staff_assignments')
          .select('*')
          .eq('staff_id', staffId)
          .eq('school_id', user.school_id);
      }

      // 2a. Charger l'ensemble des créneaux de l'établissement pour la détection proactive et instantanée des conflits
      try {
        let allSchoolQuery = supabase
          .from('staff_assignments')
          .select('id, staff_id, class_id, class_name, subject_id, subject_name, day_of_week, start_time, end_time, academic_year_id, staff:staff_id(id, first_name, last_name, campus_id)')
          .eq('school_id', user.school_id);
        
        if (targetYearId) {
          allSchoolQuery = allSchoolQuery.or(`academic_year_id.eq.${targetYearId},academic_year_id.is.null`);
        }
        let allAssignmentsData: any = null;
        const res = await allSchoolQuery;
        if (res.error) {
          const fallbackRes = await supabase
            .from('staff_assignments')
            .select('id, staff_id, class_id, class_name, subject_id, subject_name, day_of_week, start_time, end_time, staff:staff_id(id, first_name, last_name, campus_id)')
            .eq('school_id', user.school_id);
          allAssignmentsData = fallbackRes.data;
        } else {
          allAssignmentsData = res.data;
        }
        setAllSchoolAssignments(allAssignmentsData || []);
      } catch (errSchool) {
        console.warn("Erreur lors du pré-chargement des créneaux de l'école:", errSchool);
      }

      // 2b. Vérifier si l'enseignant possède un historique de cours attribués dans d'autres années
      let hasPrev = false;
      try {
        const { data: historyAssignments } = await supabase
          .from('staff_assignments')
          .select('academic_year_id')
          .eq('staff_id', staffId)
          .eq('school_id', user.school_id);

        if (historyAssignments && historyAssignments.length > 0) {
          hasPrev = historyAssignments.some(a => 
            a.academic_year_id ? a.academic_year_id !== targetYearId : false
          );
          if (!hasPrev && historyAssignments.length > 0) {
            const targetYearObj = yearsList.find(y => y.id === targetYearId);
            if (targetYearObj && (targetYearObj.status === 'PREPARATION' || targetYearObj.status === 'FUTURE')) {
              hasPrev = true;
            }
          }
        }
      } catch (eHistory) {
        console.warn("Erreur de vérification de l'historique des cours du personnel:", eHistory);
      }
      setHasPreviousCourses(hasPrev);

      // 3. Charger inscriptions et classes (même règle canonique que Structure Académique)
      let enrollsQuery = supabase
        .from('enrollments')
        .select('student_id, class_id, status')
        .eq('school_id', user.school_id);

      if (targetYearId) {
        enrollsQuery = enrollsQuery.eq('academic_year_id', targetYearId);
      }

      let classesQuery = supabase
        .from('classes')
        .select('id, name, level, campus_id')
        .eq('school_id', user.school_id)
        .order('name');
      const subjectsQuery = supabase
        .from('subjects')
        .select('id, name, code')
        .eq('school_id', user.school_id)
        .order('name');

      if (currentCampusId && isValidUuid(currentCampusId)) {
        classesQuery = classesQuery.eq('campus_id', currentCampusId);
      }

      const [staffRes, classesRes, subjectsRes, classSubjectsRes, enrollsRes] = await Promise.all([
        supabase.from('staff').select('*').eq('id', staffId).eq('school_id', user.school_id).single(),
        classesQuery,
        subjectsQuery,
        supabase
          .from('class_subjects')
          .select('id, class_id, subject_id, coefficient, subject:subjects(id, name, code)')
          .eq('school_id', user.school_id),
        enrollsQuery
      ]);

      if (staffRes.error) throw staffRes.error;

      const loadIssues: string[] = [];
      if (classesRes.error) {
        console.error('Erreur chargement classes (StaffAssignmentView):', classesRes.error);
        loadIssues.push(`classes (${classesRes.error.message})`);
      }
      if (subjectsRes.error) {
        console.error('Erreur chargement matières (StaffAssignmentView):', subjectsRes.error);
        loadIssues.push(`${terminology.subjects.toLowerCase()} (${subjectsRes.error.message})`);
      }
      if (classSubjectsRes.error) {
        console.error('Erreur chargement class_subjects (StaffAssignmentView):', classSubjectsRes.error);
        loadIssues.push(`programme (${classSubjectsRes.error.message})`);
      }
      if (enrollsRes.error) {
        console.warn('Erreur chargement inscriptions (StaffAssignmentView):', enrollsRes.error.message);
      }
      if (loadIssues.length > 0) {
        setDataLoadError(`Impossible de charger : ${loadIssues.join(', ')}.`);
      }
      
      if (staffRes.data) {
        if (currentCampusId && staffRes.data.campus_id && staffRes.data.campus_id !== currentCampusId) {
          toast.error("Vous n'avez pas l'autorisation de gérer l'assignation de ce personnel.");
          navigate('/personnel');
          return;
        }
        setStaff(staffRes.data);
        setNewAssignment(prev => ({ ...prev, hourly_rate: staffRes.data.amount?.toString() || '' }));
      }

      if (assignmentsRes.data) {
        setAssignments(assignmentsRes.data);
        const freeSlot = findFirstAvailableSlot(assignmentsRes.data, 'Lundi', activeDays);
        setNewAssignment(prev => ({
          ...prev,
          day: freeSlot.day,
          start: freeSlot.start,
          end: freeSlot.end,
          hourly_rate: staffRes.data?.amount?.toString() || prev.hourly_rate || ''
        }));
      }

      const classesData = classesRes.data || [];
      setAllClasses(classesData);

      // Calculer les inscriptions valides uniques par classe pour l'année cible
      const invalidStatuses = new Set(['ANNULE', 'ANNULÉ', 'CANCELLED', 'REJECTED', 'REJETE', 'REJETÉ']);
      const enrolledByClass = new Map<string, Set<string>>();
      if (enrollsRes.data) {
        enrollsRes.data.forEach((e: any) => {
          if (!e?.class_id || !e?.student_id) return;
          if (invalidStatuses.has(String(e.status || '').toUpperCase())) return;
          let set = enrolledByClass.get(e.class_id);
          if (!set) {
            set = new Set<string>();
            enrolledByClass.set(e.class_id, set);
          }
          set.add(String(e.student_id));
        });
      }
      const enrolledCounts: { [key: string]: number } = {};
      enrolledByClass.forEach((set, clsId) => {
        enrolledCounts[clsId] = set.size;
      });

      const targetYearObj = yearsList.find(y => y.id === targetYearId);
      const isPrepOrFuture = targetYearObj && (targetYearObj.status === 'FUTURE' || targetYearObj.status === 'PREPARATION');

      const enrolledKeys = Object.keys(enrolledCounts);
      // En mode préparation d'année ou si aucune inscription n'est encore enregistrée, on autorise toutes les classes
      const filteredClasses = classesData
        .filter(c => isPrepOrFuture || enrolledKeys.length === 0 || enrolledKeys.includes(c.id))
        .map(c => ({
          ...c,
          enrollment_count: enrolledCounts[c.id] || 0
        }));

      setAvailableClasses(filteredClasses);
      setAvailableSubjects(subjectsRes.data || []);
      setClassSubjects(classSubjectsRes.data || []);

    } catch (e: any) {
      console.error("Erreur d'initialisation:", e.message);
      setDataLoadError(e?.message || "Erreur lors du chargement des données du planning.");
    } finally {
      setLoading(false);
    }
  }, [staffId, selectedYearId, user?.school_id, currentCampusId, navigate, activeDays, terminology.subjects]);

  useEffect(() => { initModule(); }, [initModule]);

  // Changer l'année académique de travail (confirmation modale sans window.confirm)
  const applyYearSwitch = (newYearId: string) => {
    setSelectedYearId(newYearId);
    setActiveYearId(newYearId);
    setHasUnsavedChanges(false);
    setEditingId(null);
    setPendingYearSwitchId(null);
  };

  const handleYearSwitch = (newYearId: string) => {
    if (newYearId === selectedYearId) return;
    if (hasUnsavedChanges) {
      setPendingYearSwitchId(newYearId);
      return;
    }
    applyYearSwitch(newYearId);
  };

  // Analyse préalable pour l'importation de cours
  const analyzeSourceAssignments = useCallback(async (srcYearId: string, currentTargetYearId?: string) => {
    if (!srcYearId || !staffId) return;
    setImportLoading(true);
    try {
      const activeTargetId = currentTargetYearId || selectedYearId;

      // 1. Récupérer toutes les assignations du professeur depuis Supabase (strictement isolées par school_id)
      const { data, error } = await supabase
        .from('staff_assignments')
        .select('*')
        .eq('staff_id', staffId)
        .eq('school_id', user.school_id);

      if (error) throw error;

      const allAssignments = data || [];

      // Si des assignations existent en mémoire locale React (ex: ajoutées mais non encore sauvegardées),
      // les fusionner dans allAssignments pour ne perdre aucun cours
      if (assignments.length > 0) {
        const dbIds = new Set(allAssignments.map(a => String(a.id)));
        assignments.forEach(a => {
          if (!dbIds.has(String(a.id))) {
            allAssignments.push({
              id: a.id,
              staff_id: a.staff_id || staffId,
              school_id: user?.school_id,
              subject_id: a.subject_id,
              class_id: a.class_id,
              subject_name: a.subject_name,
              class_name: a.class_name,
              day_of_week: a.day_of_week,
              start_time: a.start_time,
              end_time: a.end_time,
              duration_hours: a.duration_hours,
              hourly_rate: a.hourly_rate,
              academic_year_id: activeTargetId
            });
          }
        });
      }

      const srcYearObj = allAcademicYears.find(y => y.id === srcYearId);
      const isSrcActive = srcYearObj ? (srcYearObj.is_active || srcYearObj.status === 'ACTIVE') : true;

      // 2. Filtrer les cours pour l'année source demandée
      const items = allAssignments.filter(src => {
        if (src.academic_year_id === srcYearId) return true;
        if (!src.academic_year_id && isSrcActive) return true;
        return false;
      });

      // 3. Récupérer les cours de l'année CIBLE pour vérifier les doublons et chevauchements
      const targetYearObj = allAcademicYears.find(y => y.id === activeTargetId);
      const isTargetActive = targetYearObj ? (targetYearObj.is_active || targetYearObj.status === 'ACTIVE') : false;

      const targetExistingAssignments = allAssignments.filter(a => {
        if (a.academic_year_id === activeTargetId) return true;
        if (!a.academic_year_id && isTargetActive) return true;
        return false;
      });

      if (activeTargetId === selectedYearId) {
        assignments.forEach(a => {
          if (!targetExistingAssignments.some(t => String(t.id) === String(a.id))) {
            targetExistingAssignments.push(a as any);
          }
        });
      }

      const checkTimeOverlap = (s1: string, e1: string, s2: string, e2: string) => {
        const start1 = s1.substring(0, 5);
        const end1 = e1.substring(0, 5);
        const start2 = s2.substring(0, 5);
        const end2 = e2.substring(0, 5);
        return (start1 < end2 && start2 < end1);
      };

      const analysisList = items.map(src => {
        // 0. Vérification d'appartenance au school_id du tenant courant
        const tenantCheck = validateCourseSchoolTenant(src, user?.school_id);

        // Trouver la classe équivalente dans l'année cible
        const matchingClass = allClasses.find(c => 
          String(c.id) === String(src.class_id) || 
          c.name.trim().toLowerCase() === src.class_name.trim().toLowerCase()
        );

        // Vérifier si le cours existe déjà à l'identique dans l'année CIBLE
        const isDuplicate = targetExistingAssignments.some(a => 
          a.day_of_week === src.day_of_week &&
          a.start_time.substring(0, 5) === src.start_time.substring(0, 5) &&
          (a.class_name === src.class_name || (matchingClass && String(a.class_id) === String(matchingClass.id))) &&
          (a.subject_name === src.subject_name || String(a.subject_id) === String(src.subject_id))
        );

        // Vérifier s'il y a un conflit d'horaire pour cet enseignant dans l'année CIBLE
        const hasTimeOverlap = targetExistingAssignments.some(a => 
          a.day_of_week === src.day_of_week &&
          checkTimeOverlap(src.start_time, src.end_time, a.start_time, a.end_time)
        );

        let status: 'ready' | 'duplicate' | 'time_conflict' | 'class_missing' | 'invalid_tenant' | 'invalid_day' = 'ready';
        let statusMessage = 'Prêt à être importé';

        if (!tenantCheck.isValid) {
          status = 'invalid_tenant';
          statusMessage = tenantCheck.reason || 'Cours appartenant à un autre établissement';
        } else if (src.day_of_week === 'Dimanche' && !allowsSunday) {
          status = 'invalid_day';
          statusMessage = 'Dimanche non autorisé pour un établissement classique';
        } else if (isDuplicate) {
          status = 'duplicate';
          statusMessage = 'Déjà présent dans l\'année cible';
        } else if (hasTimeOverlap) {
          status = 'time_conflict';
          statusMessage = `Conflit d'horaire pour l'enseignant le ${src.day_of_week} (${src.start_time.substring(0, 5)}-${src.end_time.substring(0, 5)})`;
        } else if (!matchingClass) {
          status = 'class_missing';
          statusMessage = `Classe "${src.class_name}" non configurée dans l'année cible`;
        }

        return {
          source: src,
          targetClassId: matchingClass?.id || null,
          status,
          statusMessage
        };
      });

      setSourceAssignments(items);
      setImportAnalysis(analysisList);

      // Pré-sélectionner uniquement les cours prêts (sans doublons ni violations tenant)
      const readyIds = analysisList.filter(a => a.status === 'ready').map(a => a.source.id);
      setSelectedImportIds(readyIds);

    } catch (err: any) {
      console.error("Erreur d'analyse des cours de l'année précédente:", err);
      toast.error("Erreur d'analyse des cours de l'année précédente: " + (err.message || err));
    } finally {
      setImportLoading(false);
    }
  }, [staffId, allClasses, assignments, allAcademicYears, user?.school_id, selectedYearId, allowsSunday]);

  const openImportModal = async () => {
    const otherYears = allAcademicYears.filter(y => y.id !== selectedYearId);
    if (otherYears.length === 0) {
      toast.info("Aucune autre année académique n'a été trouvée pour cet établissement.");
      return;
    }

    const activeYearObj = allAcademicYears.find(y => y.is_active || y.status === 'ACTIVE');

    // Récupérer la liste des années qui contiennent déjà des cours pour ce prof
    let yearsWithCourses: string[] = [];
    if (assignments.length > 0 && selectedYearId) {
      yearsWithCourses.push(selectedYearId);
    }
    try {
      const { data } = await supabase
        .from('staff_assignments')
        .select('academic_year_id')
        .eq('staff_id', staffId!)
        .eq('school_id', user.school_id);
      if (data) {
        data.forEach(d => {
          if (d.academic_year_id) yearsWithCourses.push(d.academic_year_id);
          else if (activeYearObj?.id) yearsWithCourses.push(activeYearObj.id);
        });
      }
    } catch (e) {
      console.warn("Erreur de détection des années avec cours:", e);
    }
    yearsWithCourses = Array.from(new Set(yearsWithCourses));

    const prepYearObj = allAcademicYears.find(y => y.status === 'PREPARATION' || y.status === 'FUTURE');

    let defaultTargetId = selectedYearId;
    let defaultSourceId = '';

    // Détection Intelligente :
    // Si la vue actuelle (ex: 2025-2026) A des cours et qu'une année en préparation (ex: 2026-2027) existe sans cours:
    // Définir 2026-2027 comme Cible et 2025-2026 comme Source.
    if (prepYearObj && prepYearObj.id !== selectedYearId && yearsWithCourses.includes(selectedYearId) && !yearsWithCourses.includes(prepYearObj.id)) {
      defaultTargetId = prepYearObj.id;
      defaultSourceId = selectedYearId;
    } else {
      // Si l'année cible est l'année sélectionnée, choisir la meilleure année source qui contient des cours
      const candidateSource = allAcademicYears.find(y => y.id !== defaultTargetId && yearsWithCourses.includes(y.id));
      if (candidateSource) {
        defaultSourceId = candidateSource.id;
      } else {
        const fallbackSource = allAcademicYears.find(y => y.id !== defaultTargetId && (y.is_active || y.status === 'ACTIVE' || y.status === 'PASSED')) || otherYears[0];
        defaultSourceId = fallbackSource.id;
      }
    }

    if (defaultTargetId !== selectedYearId) {
      setSelectedYearId(defaultTargetId);
      setActiveYearId(defaultTargetId);
    }
    setSourceYearId(defaultSourceId);
    setIsImportModalOpen(true);
    analyzeSourceAssignments(defaultSourceId, defaultTargetId);
  };

  const handleExecuteImport = () => {
    const itemsToImport = importAnalysis.filter(item => selectedImportIds.includes(item.source.id));
    if (itemsToImport.length === 0) {
      toast.error("Veuillez sélectionner au moins un cours à importer.");
      return;
    }

    // Validation stricte du tenant school_id pour chaque enregistrement avant de valider l'importation
    for (const item of itemsToImport) {
      const validation = validateCourseSchoolTenant(item.source, user?.school_id);
      if (!validation.isValid) {
        toast.error(`Validation d'importation refusée : ${validation.reason}`);
        return;
      }
    }

    let addedCount = 0;
    const newAssignmentsToAdd: StaffAssignment[] = [];

    itemsToImport.forEach(item => {
      const src = item.source;
      const targetCls = allClasses.find(c => String(c.id) === String(item.targetClassId) || c.name === src.class_name);

      newAssignmentsToAdd.push({
        id: `temp-imp-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        staff_id: staffId!,
        subject_id: src.subject_id,
        class_id: targetCls?.id || src.class_id || null,
        subject_name: src.subject_name,
        class_name: targetCls?.name || src.class_name,
        day_of_week: src.day_of_week,
        start_time: src.start_time,
        end_time: src.end_time,
        duration_hours: src.duration_hours,
        hourly_rate: src.hourly_rate || (staff?.pay_type === 'Horaire' ? (staff?.amount || 0) : 0)
      });
      addedCount++;
    });

    setAssignments(prev => [...prev, ...newAssignmentsToAdd]);
    setHasUnsavedChanges(true);
    setIsImportModalOpen(false);

    const targetYearObj = allAcademicYears.find(y => y.id === selectedYearId);
    toast.success(`${addedCount} cours importé(s) pour l'année ${targetYearObj?.label || ''}. N'oubliez pas de cliquer sur "Finaliser les Affectations".`);
  };

  const startEdit = useCallback((a: StaffAssignment) => {
    setEditingId(a.id);
    setSlotTouched(true);
    const cls = allClasses.find(c => a.class_id && String(c.id) === String(a.class_id))
      || allClasses.find(c => c.name === a.class_name);
    setNewAssignment({
      subject_id: a.subject_id,
      class_id: cls?.id || a.class_id || '',
      day: a.day_of_week,
      start: a.start_time.substring(0, 5),
      end: a.end_time.substring(0, 5),
      hourly_rate: a.hourly_rate?.toString() || staff?.amount?.toString() || ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [allClasses, staff]);

  const cancelEdit = () => {
    setEditingId(null);
    setAllowAllSubjects(false);
    setSlotTouched(false);
    const freeSlot = findFirstAvailableSlot(assignments, 'Lundi', activeDays);
    setNewAssignment({
      subject_id: '',
      class_id: '',
      day: freeSlot.day,
      start: freeSlot.start,
      end: freeSlot.end,
      hourly_rate: staff?.amount?.toString() || ''
    });
    setFormError(null);
  };

  const cloneAssignment = useCallback((a: StaffAssignment) => {
    setEditingId(null);
    setSlotTouched(true);
    const cls = allClasses.find(c => a.class_id && String(c.id) === String(a.class_id))
      || allClasses.find(c => c.name === a.class_name);
    const targetDay = !allowsSunday && a.day_of_week === 'Dimanche' ? 'Lundi' : a.day_of_week;
    setNewAssignment({
      subject_id: a.subject_id,
      class_id: cls?.id || a.class_id || '',
      day: targetDay,
      start: a.start_time.substring(0, 5),
      end: a.end_time.substring(0, 5),
      hourly_rate: a.hourly_rate?.toString() || staff?.amount?.toString() || ''
    });
    if (!allowsSunday && a.day_of_week === 'Dimanche') {
      toast.info("Créneau dupliqué sur Lundi (le dimanche est exclu en cycle classique).");
    } else {
      toast.info("Paramètres dupliqués. Ajustez le jour ou l'horaire puis ajoutez au planning.");
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [allClasses, staff, allowsSunday]);

  // Durée calculée en temps réel pour l'aperçu du formulaire
  const currentSlotDuration = useMemo(() => {
    if (!newAssignment.start || !newAssignment.end) return null;
    const start = new Date(`2000-01-01T${newAssignment.start}`);
    const end = new Date(`2000-01-01T${newAssignment.end}`);
    const diffMinutes = (end.getTime() - start.getTime()) / (1000 * 60);
    if (diffMinutes <= 0) return { valid: false, text: "Invalide (Fin <= Début)", hours: 0 };
    const h = Math.floor(diffMinutes / 60);
    const m = diffMinutes % 60;
    const hoursNum = diffMinutes / 60;
    return {
      valid: true,
      text: m > 0 ? `${h}h${m.toString().padStart(2, '0')}` : `${h}h00`,
      hours: hoursNum
    };
  }, [newAssignment.start, newAssignment.end]);

  // Helper to convert HH:MM to minutes
  const timeToMinutes = (t: string): number => {
    if (!t) return -1;
    const parts = t.trim().split(':');
    if (parts.length < 2) return -1;
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return -1;
    return h * 60 + m;
  };

  const formatMinutes = (totalMinutes: number): string => {
    const norm = ((totalMinutes % 1440) + 1440) % 1440;
    const h = Math.floor(norm / 60);
    const m = norm % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  };

  // Détection proactive et immédiate des conflits lors de la saisie (avant toute sauvegarde)
  const liveConflict = useMemo<AssignmentConflict | null>(() => {
    // 0. Protection UX anti-alerte intempestive :
    // Si le formulaire est à l'état initial (aucun choix effectué par l'utilisateur : pas de classe choisie,
    // pas d'édition en cours, et aucun créneau horaire touché), on n'affiche aucun avertissement prématuré.
    if (!editingId && !newAssignment.class_id && !slotTouched) {
      return null;
    }

    if (!newAssignment.start || !newAssignment.end || !newAssignment.day) {
      return null;
    }

    const checkOverlap = (start1: string, end1: string, start2: string, end2: string) => {
      const s1 = timeToMinutes(start1);
      const e1 = timeToMinutes(end1);
      const s2 = timeToMinutes(start2);
      const e2 = timeToMinutes(end2);
      if (s1 === -1 || e1 === -1 || s2 === -1 || e2 === -1) return false;
      return (s1 < e2 && s2 < e1);
    };

    const startMin = timeToMinutes(newAssignment.start);
    const endMin = timeToMinutes(newAssignment.end);
    const diffMinutes = endMin - startMin;

    // 1. Incohérence chronologique
    if (diffMinutes <= 0) {
      return {
        type: 'time_order',
        title: "Heure de fin antérieure ou égale au début",
        message: `L'heure de fin (${newAssignment.end}) doit être strictement postérieure à l'heure de début (${newAssignment.start}).`,
        recommendation: "Ajustez les heures pour définir un créneau chronologiquement valide.",
        suggestedStart: newAssignment.end,
        suggestedEnd: newAssignment.start,
        details: {
          day: newAssignment.day,
          startTime: newAssignment.start,
          endTime: newAssignment.end
        }
      };
    }

    // 2. Durée minimale
    if (diffMinutes < 15) {
      return {
        type: 'duration',
        title: "Durée de créneau trop courte",
        message: `La durée minimale requise pour un cours est de 15 minutes (${Math.round(diffMinutes)} min saisie).`,
        recommendation: "Augmentez la durée du créneau horaire.",
        suggestedStart: newAssignment.start,
        suggestedEnd: formatMinutes(startMin + 60),
        details: {
          day: newAssignment.day,
          startTime: newAssignment.start,
          endTime: newAssignment.end
        }
      };
    }

    const teacherName = staff ? formatStudentName(staff.last_name, staff.first_name).fullName : 'Cet enseignant';
    const reqDur = Math.max(60, diffMinutes > 0 ? diffMinutes : 120);

    // 3. Conflit enseignant dans la liste locale de la session en cours
    const localTeacherOverlap = assignments.find(a => {
      if (String(a.id) === String(editingId)) return false;
      if (a.day_of_week !== newAssignment.day) return false;
      if (!a.start_time || !a.end_time) return false;
      const s = a.start_time.substring(0, 5);
      const e = a.end_time.substring(0, 5);
      return checkOverlap(newAssignment.start, newAssignment.end, s, e);
    });

    if (localTeacherOverlap) {
      const tStart = localTeacherOverlap.start_time.substring(0, 5);
      const tEnd = localTeacherOverlap.end_time.substring(0, 5);
      const nextEnd = formatMinutes(timeToMinutes(tEnd) + reqDur);
      return {
        type: 'teacher',
        title: "Conflit d'horaire pour l'enseignant détecté",
        message: `${teacherName} est déjà programmé(e) pour un cours en "${localTeacherOverlap.class_name || 'autre classe'}" (${localTeacherOverlap.subject_name || 'Cours'}) de ${tStart} à ${tEnd} le ${newAssignment.day}.`,
        recommendation: `Un enseignant ne peut pas être à deux endroits simultanément. Vous pouvez débuter ce cours à partir de ${tEnd}, ou choisir un autre jour.`,
        suggestedStart: tEnd,
        suggestedEnd: nextEnd,
        details: {
          teacherName,
          className: localTeacherOverlap.class_name,
          subjectName: localTeacherOverlap.subject_name,
          day: newAssignment.day,
          startTime: tStart,
          endTime: tEnd
        }
      };
    }

    // 4. Conflit enseignant dans l'ensemble des créneaux de l'école (base de données)
    const dbTeacherOverlap = allSchoolAssignments.find(a => {
      if (String(a.id) === String(editingId)) return false;
      if (String(a.staff_id) !== String(staffId)) return false;
      if (a.day_of_week !== newAssignment.day) return false;
      if (!a.start_time || !a.end_time) return false;
      const s = a.start_time.substring(0, 5);
      const e = a.end_time.substring(0, 5);
      return checkOverlap(newAssignment.start, newAssignment.end, s, e);
    });

    if (dbTeacherOverlap) {
      const tStart = dbTeacherOverlap.start_time.substring(0, 5);
      const tEnd = dbTeacherOverlap.end_time.substring(0, 5);
      const nextEnd = formatMinutes(timeToMinutes(tEnd) + reqDur);
      return {
        type: 'teacher',
        title: "Conflit d'horaire pour l'enseignant détecté",
        message: `${teacherName} est déjà programmé(e) pour un cours en "${dbTeacherOverlap.class_name || 'autre classe'}" (${dbTeacherOverlap.subject_name || 'Cours'}) de ${tStart} à ${tEnd} le ${newAssignment.day}.`,
        recommendation: `Un enseignant ne peut pas être à deux endroits simultanément. Vous pouvez débuter ce cours à partir de ${tEnd}, ou choisir un autre jour.`,
        suggestedStart: tEnd,
        suggestedEnd: nextEnd,
        details: {
          teacherName,
          className: dbTeacherOverlap.class_name,
          subjectName: dbTeacherOverlap.subject_name,
          day: newAssignment.day,
          startTime: tStart,
          endTime: tEnd
        }
      };
    }

    // 5. Conflit classe (la classe sélectionnée a déjà un cours sur ce créneau)
    if (newAssignment.class_id) {
      const selectedCls = allClasses.find(c => String(c.id) === String(newAssignment.class_id));
      const targetClassName = selectedCls?.name || 'la classe';

      // 5a. Vérifier dans la liste locale de la session
      const localClassOverlap = assignments.find(a => {
        if (String(a.id) === String(editingId)) return false;
        if (a.day_of_week !== newAssignment.day) return false;
        if (!a.start_time || !a.end_time) return false;

        const isOverlapping = checkOverlap(newAssignment.start, newAssignment.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5));
        if (!isOverlapping) return false;

        if (a.class_id && newAssignment.class_id) {
          return String(a.class_id) === String(newAssignment.class_id);
        }
        return a.class_name === selectedCls?.name;
      });

      if (localClassOverlap) {
        const cStart = localClassOverlap.start_time.substring(0, 5);
        const cEnd = localClassOverlap.end_time.substring(0, 5);
        const nextEnd = formatMinutes(timeToMinutes(cEnd) + reqDur);
        return {
          type: 'class',
          title: `Conflit d'horaire pour la classe ${targetClassName} détecté`,
          message: `La classe "${targetClassName}" a déjà un cours de "${localClassOverlap.subject_name}" programmé de ${cStart} à ${cEnd} le ${newAssignment.day}.`,
          recommendation: `Une classe ne peut avoir qu'un seul cours à la fois. Veuillez choisir un horaire débutant à partir de ${cEnd} ou changer de jour.`,
          suggestedStart: cEnd,
          suggestedEnd: nextEnd,
          details: {
            teacherName,
            className: targetClassName,
            subjectName: localClassOverlap.subject_name,
            day: newAssignment.day,
            startTime: cStart,
            endTime: cEnd
          }
        };
      }

      // 5b. Vérifier dans allSchoolAssignments (cours dispensés par un autre prof dans cette même classe)
      const dbClassOverlap = allSchoolAssignments.find(a => {
        if (String(a.id) === String(editingId)) return false;
        if (String(a.staff_id) === String(staffId)) return false;
        if (a.day_of_week !== newAssignment.day) return false;
        if (!a.start_time || !a.end_time) return false;

        const isOverlapping = checkOverlap(newAssignment.start, newAssignment.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5));
        if (!isOverlapping) return false;

        if (a.class_id && newAssignment.class_id) {
          return String(a.class_id) === String(newAssignment.class_id);
        }
        if (a.class_name === selectedCls?.name) {
          if (a.staff?.campus_id && selectedCls?.campus_id && a.staff.campus_id !== selectedCls.campus_id) {
            return false;
          }
          return true;
        }
        return false;
      });

      if (dbClassOverlap) {
        const cStart = dbClassOverlap.start_time.substring(0, 5);
        const cEnd = dbClassOverlap.end_time.substring(0, 5);
        const otherStaff = dbClassOverlap.staff;
        const otherStaffName = otherStaff ? formatStudentName(otherStaff.last_name, otherStaff.first_name).fullName : 'un autre enseignant';
        const nextEnd = formatMinutes(timeToMinutes(cEnd) + reqDur);
        return {
          type: 'class',
          title: `Conflit d'horaire pour la classe ${targetClassName} détecté`,
          message: `La classe "${targetClassName}" a déjà un cours de "${dbClassOverlap.subject_name || 'Matière'}" assuré par ${otherStaffName} de ${cStart} à ${cEnd} le ${newAssignment.day}.`,
          recommendation: `Une classe ne peut avoir qu'un seul cours à la fois. Veuillez choisir un horaire débutant à partir de ${cEnd} ou changer de jour.`,
          suggestedStart: cEnd,
          suggestedEnd: nextEnd,
          details: {
            teacherName: otherStaffName,
            className: targetClassName,
            subjectName: dbClassOverlap.subject_name,
            day: newAssignment.day,
            startTime: cStart,
            endTime: cEnd
          }
        };
      }
    }

    return null;
  }, [newAssignment, assignments, allSchoolAssignments, staff, staffId, editingId, allClasses, slotTouched]);

  const applySuggestedSlot = (suggestedStart: string, suggestedEnd: string, suggestedDay?: string) => {
    setSlotTouched(true);
    setNewAssignment(prev => ({
      ...prev,
      start: suggestedStart,
      end: suggestedEnd,
      ...(suggestedDay ? { day: suggestedDay } : {})
    }));
    setFormError(null);
    toast.success(`Créneau horaire corrigé : ${suggestedStart} - ${suggestedEnd} (${suggestedDay || newAssignment.day})`);
  };

  const activeConflict = liveConflict || (formError ? {
    type: 'validation' as const,
    title: formError.title,
    message: formError.message,
    recommendation: "Veuillez corriger les informations indiquées avant de valider."
  } : null);

  const { affiliatedSubjects, otherSubjects } = useMemo(() => {
    if (!newAssignment.class_id) {
      return { affiliatedSubjects: [], otherSubjects: availableSubjects };
    }

    // Source de vérité unique : STRICTEMENT les matières officielles de class_subjects pour cet ID exact de classe
    // (Empêche les doublons inter-annexes par nom et évite de gonfler le compteur avec d'anciennes affectations hors programme)
    const validSubjectsById = new Map<string, any>();
    availableSubjects.forEach((s) => {
      if (s?.id) validSubjectsById.set(String(s.id), s);
    });

    const affiliatedMap = new Map<string, any>();
    classSubjects.forEach(cs => {
      if (!cs?.class_id || String(cs.class_id) !== String(newAssignment.class_id)) return;
      const subjId = String(cs.subject_id || '');
      const validSubj = validSubjectsById.get(subjId);
      if (validSubj && !affiliatedMap.has(subjId)) {
        const parsedCoef = Number(cs.coefficient);
        affiliatedMap.set(subjId, {
          ...validSubj,
          coefficient: Number.isFinite(parsedCoef) && parsedCoef > 0 ? parsedCoef : undefined
        });
      }
    });

    const affiliated = Array.from(affiliatedMap.values()).sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'fr')
    );
    const others = availableSubjects.filter(s => !affiliatedMap.has(String(s.id)));

    return {
      affiliatedSubjects: affiliated,
      otherSubjects: others
    };
  }, [newAssignment.class_id, classSubjects, availableSubjects]);

  // Backward compatibility alias
  const filteredSubjects = affiliatedSubjects.length > 0 ? affiliatedSubjects : availableSubjects;

  const classSelectorItems: ClassSelectorItem[] = useMemo(() => {
    const showCampus = Boolean(campuses && campuses.length > 1 && !currentCampusId);
    return availableClasses.map(c => {
      const campusLabel = showCampus && c.campus_id ? campusNameById.get(c.campus_id) : null;
      return {
        id: c.id,
        name: `${c.name}${campusLabel ? ` · ${campusLabel}` : ''} (${c.enrollment_count} inscrit${c.enrollment_count > 1 ? 's' : ''})`,
        students_count: c.enrollment_count,
        level: c.level || undefined
      };
    });
  }, [availableClasses, campuses, currentCampusId, campusNameById]);

  // STRICTITÉ ABSOLUE : reflète exactement le programme officiel de la classe sélectionnée
  const subjectSelectorItems: SubjectSelectorItem[] = useMemo(() => {
    if (!newAssignment.class_id) {
      return availableSubjects.map(s => ({
        id: s.id,
        name: s.name,
        code: s.code
      }));
    }

    // Cas 1 : La classe a des matières au programme et le mode secours n'est pas activé
    if (affiliatedSubjects.length > 0 && !allowAllSubjects) {
      const list: SubjectSelectorItem[] = affiliatedSubjects.map(s => ({
        id: s.id,
        name: s.name,
        code: s.code ? `${s.code} • Au programme` : 'Au programme',
        coefficient: s.coefficient
      }));
      // En mode édition d'un cours hors programme, préserver la matière sélectionnée avec son vrai statut
      if (editingId && newAssignment.subject_id && !affiliatedSubjects.some(s => String(s.id) === String(newAssignment.subject_id))) {
        const editedSubj = availableSubjects.find(s => String(s.id) === String(newAssignment.subject_id));
        if (editedSubj) {
          list.push({
            id: editedSubj.id,
            name: editedSubj.name,
            code: editedSubj.code ? `${editedSubj.code} • Hors programme` : 'Hors programme'
          });
        }
      }
      return list;
    }

    // Cas 2 : Mode secours activé OU classe sans matière configurée
    const list: SubjectSelectorItem[] = [];
    const seen = new Set<string>();

    affiliatedSubjects.forEach(s => {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        list.push({
          id: s.id,
          name: s.name,
          code: s.code ? `${s.code} • Au programme` : 'Au programme',
          coefficient: s.coefficient
        });
      }
    });

    otherSubjects.forEach(s => {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        list.push({
          id: s.id,
          name: s.name,
          code: s.code ? `${s.code} • Hors programme` : 'Hors programme'
        });
      }
    });

    return list;
  }, [newAssignment.class_id, newAssignment.subject_id, affiliatedSubjects, otherSubjects, availableSubjects, allowAllSubjects, editingId]);

  const removeAssignment = useCallback((aid: string) => {
    setAssignments(prev => prev.filter(a => String(a.id) !== String(aid)));
    setHasUnsavedChanges(true);
    setSaveStatus('idle');
    if (editingId === aid) cancelEdit();
  }, [editingId]);

  const handleProcessAssignment = async () => {
    setFormError(null);
    if (!newAssignment.subject_id || !newAssignment.class_id) {
      setFormError({
        title: "Champs manquants",
        message: `Veuillez choisir un(e) ${terminology.class.toLowerCase()} et un(e) ${terminology.subject.toLowerCase()}.`
      });
      return;
    }

    if (newAssignment.day === 'Dimanche' && !allowsSunday) {
      setFormError({
        title: "Jour non autorisé (Cycle Classique)",
        message: "Les cours du dimanche ne sont pas autorisés pour un établissement classique. Veuillez choisir un créneau du lundi au samedi."
      });
      return;
    }
    
    const start = new Date(`2000-01-01T${newAssignment.start}`);
    const end = new Date(`2000-01-01T${newAssignment.end}`);
    const diffMinutes = (end.getTime() - start.getTime()) / (1000 * 60);
    const diffHours = diffMinutes / 60;

    if (diffMinutes <= 0) {
      setFormError({
        title: "Erreur de saisie",
        message: `L'heure de fin (${newAssignment.end}) doit être strictement après l'heure de début (${newAssignment.start}).`
      });
      return;
    }

    if (diffMinutes < 15) {
      setFormError({
        title: "Durée trop courte",
        message: `Un cours doit durer au minimum 15 minutes. Vous avez saisi ${diffMinutes} minutes.`
      });
      return;
    }

    const sub = availableSubjects.find(s => String(s.id) === String(newAssignment.subject_id));
    const cls = allClasses.find(c => String(c.id) === String(newAssignment.class_id));

    // Vérification stricte : s'assurer que la matière appartient au programme de la classe choisie
    if (affiliatedSubjects.length > 0 && !allowAllSubjects) {
      const isAffiliated = affiliatedSubjects.some(s => String(s.id) === String(newAssignment.subject_id));
      if (!isAffiliated) {
        setFormError({
          title: "Matière non conforme au programme",
          message: `La matière "${sub?.name || 'sélectionnée'}" n'est pas inscrite au programme officiel de la classe "${cls?.name || 'choisie'}". Veuillez choisir une matière de cette classe.`
        });
        return;
      }
    }

    // Fonction utilitaire pour vérifier le chevauchement strict
    // Si start1 == end2 ou start2 == end1, ce n'est PAS un chevauchement (les cours peuvent s'enchaîner)
    const checkOverlap = (start1: string, end1: string, start2: string, end2: string) => {
      return (start1 < end2 && start2 < end1);
    };

    // 1. Vérifier les conflits pour ce professeur (il ne peut pas être à deux endroits en même temps)
    const teacherOverlap = assignments.find(a => 
      a.day_of_week === newAssignment.day && 
      String(a.id) !== String(editingId) &&
      checkOverlap(newAssignment.start, newAssignment.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5))
    );

    if (teacherOverlap) {
      const tStart = teacherOverlap.start_time.substring(0, 5);
      const tEnd = teacherOverlap.end_time.substring(0, 5);
      setFormError({
        title: "Conflit d'horaire pour ce professeur !",
        message: `Il/Elle enseigne déjà en ${teacherOverlap.class_name} le ${teacherOverlap.day_of_week} de ${tStart} à ${tEnd}.\n\n💡 Règle : Un professeur ne peut pas être à deux endroits en même temps.\n✅ Solution : Vous pouvez commencer ce nouveau cours exactement à ${tEnd}, ou laisser une pause (ex: 10-15 min) et commencer après.`
      });
      return;
    }

    // 2. Vérifier les conflits pour la classe dans la liste LOCALE (pas encore en base)
    const localClassOverlap = assignments.find(a => {
      if (a.day_of_week !== newAssignment.day || String(a.id) === String(editingId)) return false;
      
      const isOverlapping = checkOverlap(newAssignment.start, newAssignment.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5));
      if (!isOverlapping) return false;

      if (a.class_id && newAssignment.class_id) {
        return String(a.class_id) === String(newAssignment.class_id);
      }
      return a.class_name === cls?.name;
    });

    if (localClassOverlap) {
      setFormError({
        title: `Conflit local pour la classe ${cls?.name} !`,
        message: `Vous avez déjà ajouté un cours de ${localClassOverlap.subject_name} pour cette classe le ${localClassOverlap.day_of_week} de ${localClassOverlap.start_time.substring(0, 5)} à ${localClassOverlap.end_time.substring(0, 5)} dans cette session.\n\n💡 Règle : Une classe ne peut avoir qu'un seul cours à la fois.`
      });
      return;
    }

    // 3. Vérifier les conflits pour la classe en BASE DE DONNÉES (avec d'autres professeurs)
    setIsSaving(true);
    try {
      // Pour respecter le multi-annexe / multi-campus, on filtre par school_id et jour,
      // puis on filtre de manière précise en mémoire par class_id ou class_name + campus_id.
      let query = supabase
        .from('staff_assignments')
        .select('*, staff!inner(first_name, last_name, school_id, campus_id)')
        .eq('school_id', user.school_id)
        .eq('day_of_week', newAssignment.day);
      
      if (activeYearId) {
        query = query.eq('academic_year_id', activeYearId);
      }

      let { data: classAssignments, error } = await query;
      
      // Fallback if academic_year_id column is missing
      if (error && (error.code === '42703' || error.message?.includes('academic_year_id')) && activeYearId) {
        const fallbackQuery = supabase
          .from('staff_assignments')
          .select('*, staff!inner(first_name, last_name, school_id, campus_id)')
          .eq('school_id', user.school_id)
          .eq('day_of_week', newAssignment.day);
        const fallback = await fallbackQuery;
        classAssignments = fallback.data;
        error = fallback.error;
      }

      if (error) throw error;

      if (classAssignments) {
        const classOverlap = classAssignments.find(a => {
          if (String(a.staff_id) === String(staffId)) return false; // Exclure le prof actuel (déjà vérifié ou c'est une modification)
          
          const isOverlapping = checkOverlap(newAssignment.start, newAssignment.end, a.start_time.substring(0, 5), a.end_time.substring(0, 5));
          if (!isOverlapping) return false;

          // Si les horaires se chevauchent, vérifier si c'est la même classe (multi-annexe / multi-campus)
          if (a.class_id && newAssignment.class_id) {
            return String(a.class_id) === String(newAssignment.class_id);
          }

          // Fallback par nom de classe + campus si l'id n'est pas renseigné
          if (a.class_name === cls?.name) {
            // Si le campus de l'enseignant est différent du campus de notre classe, ce n'est pas un conflit
            if (a.staff?.campus_id && cls?.campus_id && a.staff.campus_id !== cls.campus_id) {
              return false;
            }
            return true;
          }

          return false;
        });

        if (classOverlap) {
          const cStart = classOverlap.start_time.substring(0, 5);
          const cEnd = classOverlap.end_time.substring(0, 5);
          const profName = classOverlap.staff ? formatStudentName(classOverlap.staff.last_name, classOverlap.staff.first_name).fullName : 'un autre professeur';
          setFormError({
            title: `Conflit d'horaire pour la classe ${cls?.name} !`,
            message: `Cette classe a déjà un cours de ${classOverlap.subject_name} avec ${profName} le ${classOverlap.day_of_week} de ${cStart} à ${cEnd}.\n\n💡 Règle : Une classe ne peut avoir qu'un seul cours à la fois.\n✅ Solution : Veuillez choisir une heure de début à partir de ${cEnd}.`
          });
          setIsSaving(false);
          return;
        }
      }
    } catch (err) {
      console.error("Erreur lors de la vérification des conflits:", err);
    }
    setIsSaving(false);

    const updatedData: StaffAssignment = {
      id: editingId || `temp-${Date.now()}`,
      staff_id: staffId!,
      subject_id: newAssignment.subject_id,
      class_id: newAssignment.class_id,
      subject_name: sub?.name || 'Matière inconnue',
      class_name: cls?.name || 'Classe inconnue',
      day_of_week: newAssignment.day,
      start_time: newAssignment.start,
      end_time: newAssignment.end,
      duration_hours: parseFloat(diffHours.toFixed(2)),
      hourly_rate: parseFloat(newAssignment.hourly_rate) || 0
    };

    const updatedAssignments = editingId 
      ? assignments.map(a => String(a.id) === String(editingId) ? updatedData : a)
      : [...assignments, updatedData];

    setAssignments(updatedAssignments);
    if (editingId) setEditingId(null);

    const nextFree = findFirstAvailableSlot(updatedAssignments, 'Lundi', activeDays);
    setNewAssignment({ 
      subject_id: '', 
      class_id: '', 
      day: nextFree.day, 
      start: nextFree.start, 
      end: nextFree.end, 
      hourly_rate: staff?.amount?.toString() || '' 
    });
    setSlotTouched(false);
    setHasUnsavedChanges(true);
    setSaveStatus('idle');
  };

  const handleSaveAll = async () => {
    if (!staffId || !user?.school_id) return;
    setIsSaving(true);
    setSaveStatus('idle');
    const targetYearId = selectedYearId || activeYearId;

    try {
      const targetYearObj = allAcademicYears.find(y => y.id === targetYearId);
      const isTargetActive = targetYearObj?.is_active || targetYearObj?.status === 'ACTIVE';

      // 0. Pre-validation locale des chevauchements d'horaires pour cet enseignant
      const checkOverlap = (s1: string, e1: string, s2: string, e2: string) => {
        const start1 = s1.substring(0, 5);
        const end1 = e1.substring(0, 5);
        const start2 = s2.substring(0, 5);
        const end2 = e2.substring(0, 5);
        return (start1 < end2 && start2 < end1);
      };

      for (let i = 0; i < assignments.length; i++) {
        for (let j = i + 1; j < assignments.length; j++) {
          const a1 = assignments[i];
          const a2 = assignments[j];
          if (a1.day_of_week === a2.day_of_week && checkOverlap(a1.start_time, a1.end_time, a2.start_time, a2.end_time)) {
            const s1 = a1.start_time.substring(0, 5);
            const e1 = a1.end_time.substring(0, 5);
            const s2 = a2.start_time.substring(0, 5);
            const e2 = a2.end_time.substring(0, 5);
            setFormError({
              title: "Conflit d'horaire pour l'enseignant !",
              message: `Cet enseignant a deux cours programmés sur des créneaux qui se chevauchent le ${a1.day_of_week} :\n• ${a1.subject_name} (${a1.class_name}) de ${s1} à ${e1}\n• ${a2.subject_name} (${a2.class_name}) de ${s2} à ${e2}\n\n💡 Solution : Supprimez ou modifiez l'un des deux cours en conflit avant de finaliser.`
            });
            setIsSaving(false);
            return;
          }
        }
      }

      // 1. Nettoyage
      let delError;
      if (targetYearId) {
        let delQuery = supabase
          .from('staff_assignments')
          .delete()
          .eq('staff_id', staffId)
          .eq('school_id', user.school_id);

        if (isTargetActive) {
          delQuery = delQuery.or(`academic_year_id.eq.${targetYearId},academic_year_id.is.null`);
        } else {
          delQuery = delQuery.eq('academic_year_id', targetYearId);
        }

        const { error: errDel } = await delQuery;
        delError = errDel;
      } else {
        const { error: errAll } = await supabase
          .from('staff_assignments')
          .delete()
          .eq('staff_id', staffId)
          .eq('school_id', user.school_id);
        delError = errAll;
      }

      if (delError && delError.code !== '42703' && !delError.message?.includes('academic_year_id')) throw delError;

      // 2. Insertion avec formatage strict
      if (assignments.length > 0) {
        const dataToInsert = assignments.map(a => {
          const resolvedClassId = a.class_id || allClasses.find(c => 
            c.id === a.class_id || c.name?.trim().toLowerCase() === a.class_name?.trim().toLowerCase()
          )?.id;
          const item: any = {
            staff_id: staffId,
            school_id: user.school_id,
            subject_id: a.subject_id || null,
            class_id: resolvedClassId || null,
            subject_name: a.subject_name,
            class_name: a.class_name,
            day_of_week: a.day_of_week,
            start_time: a.start_time.length === 5 ? `${a.start_time}:00` : a.start_time,
            end_time: a.end_time.length === 5 ? `${a.end_time}:00` : a.end_time,
            duration_hours: a.duration_hours,
            hourly_rate: a.hourly_rate || 0
          };
          
          if (targetYearId) {
            item.academic_year_id = targetYearId;
          }
          
          return item;
        });
        
        const { error: insError } = await supabase
          .from('staff_assignments')
          .insert(dataToInsert);
        
        if (insError) {
          // If insert failed because of missing column, retry without it
          if (insError.code === '42703' || insError.message?.includes('academic_year_id')) {
            const fallbackData = dataToInsert.map(({ academic_year_id, ...rest }) => rest);
            const { error: retryError } = await supabase
              .from('staff_assignments')
              .insert(fallbackData);
            if (retryError) throw retryError;
          } else if (isTeacherScheduleOverlapDbError(insError)) {
            const repairRes = await tryScopeStaffAssignmentsTriggerToAcademicYear();
            if (repairRes.repaired) {
              const { error: retryError } = await supabase
                .from('staff_assignments')
                .insert(dataToInsert);
              if (retryError) throw retryError;
            } else {
              throw insError;
            }
          } else {
            throw insError;
          }
        }

        // Ne pas modifier silencieusement class_subjects lors d'une affectation d'enseignant :
        // Structure Académique reste la source de vérité unique du programme officiel de chaque classe.
      }

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'staff',
        entity_id: staffId,
        details: { type: 'assignments', count: assignments.length }
      });

      setSaveStatus('success');
      setHasUnsavedChanges(false);
      invalidateSchoolAcademicCaches(user.school_id);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('edunova_academic_year_updated', {
            detail: { schoolId: user.school_id, activeYearId: targetYearId },
          })
        );
      }
      
      // Feedback et redirection
      setTimeout(() => {
        navigate('/personnel');
      }, 1500);

    } catch (err: any) {
      const serializedError = err.message || err.details || JSON.stringify(err);
      console.error("Échec de la finalisation:", serializedError);
      setSaveStatus('error');
      
      // Gestion spécifique des erreurs
      if (err.code === '42501' || err.message?.includes('row-level security')) {
        setFormError({
          title: "Accès Refusé (Sécurité RLS)",
          message: "Le système de sécurité de la base de données a bloqué l'enregistrement.\n\nCeci est dû à une politique de sécurité stricte sur la table des assignations. Veuillez demander à l'administrateur d'exécuter le script de correction SQL 'fix_staff_assignments_rls.sql' dans Supabase."
        });
      } else if (serializedError.toLowerCase().includes('déjà un cours') || serializedError.toLowerCase().includes('créneau') || serializedError.toLowerCase().includes('overlap') || serializedError.toLowerCase().includes('conflict')) {
        setFormError({
          title: "Conflit d'horaire dans l'emploi du temps !",
          message: targetYearId
            ? "Un créneau de cet enseignant a été bloqué par une règle de vérification horaire de la base de données (souvent liée aux cours d'une année académique précédente).\n\n💡 Solution : Vérifiez qu'il n'y a pas de doublon dans la liste ci-dessous, ou demandez à l'administrateur d'appliquer le correctif SQL de séparation des horaires par année académique."
            : "Cet enseignant a déjà un cours prévu sur ce même créneau horaire.\n\n💡 Solution : Vérifiez la liste de vos cours attribués ci-dessous et supprimez le cours en double ou modifiez son horaire avant de cliquer à nouveau sur 'Finaliser les Affectations'."
        });
      } else {
        setFormError({
          title: "Erreur de sauvegarde",
          message: `Impossible d'enregistrer les modifications. ${serializedError}`
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const weeklyHours = useMemo(() => assignments.reduce((acc, curr) => acc + curr.duration_hours, 0), [assignments]);
  const projectedMonthlyIncome = useMemo(() => {
    if (!staff) return 0;
    const fixedSalary = staff.pay_type === 'Fixe' ? (staff.amount || 0) : 0;
    const assignmentsSalary = assignments.reduce((acc, a) => {
      const rate = a.hourly_rate || (staff.pay_type === 'Horaire' ? (staff.amount || 0) : 0);
      return acc + ((a.duration_hours || 0) * rate * 4);
    }, 0);
    
    if (assignments.length > 0) {
      return fixedSalary + assignmentsSalary;
    }
    return staff.pay_type === 'Horaire' ? (weeklyHours * 4 * (staff.amount || 0)) : (staff.amount || 0);
  }, [staff, assignments, weeklyHours]);

  // Condition d'affichage intelligente du bouton d'importation
  const canShowImportButton = useMemo(() => {
    if (!selectedYearId || !allAcademicYears.length) return false;
    const targetYearObj = allAcademicYears.find(y => y.id === selectedYearId);
    
    // 1. Année cible en préparation ou active
    const isTargetValid = targetYearObj ? (
      targetYearObj.status === 'PREPARATION' || 
      targetYearObj.status === 'FUTURE' || 
      targetYearObj.status === 'ACTIVE' || 
      targetYearObj.is_active === true
    ) : false;

    // 2. Aucun cours réattribué sur cette année cible pour ce prof
    const hasNoTargetAssignments = assignments.length === 0;

    // 3. Prof non-nouveau avec historique de cours précédents
    return Boolean(isTargetValid && hasNoTargetAssignments && hasPreviousCourses);
  }, [selectedYearId, allAcademicYears, assignments.length, hasPreviousCourses]);

  const handleImportPrevious = async () => {
    if (!activeYearId) {
      toast.error("Aucune année académique active n'a été trouvée.");
      return;
    }
    
    setIsSaving(true);
    try {
      const { data, error } = await supabase
        .from('staff_assignments')
        .select('*')
        .eq('staff_id', staffId)
        .eq('school_id', user.school_id)
        .neq('academic_year_id', activeYearId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      if (!data || data.length === 0) {
        toast.info("Aucune attribution trouvée pour les années précédentes.");
        return;
      }

      const latestYearId = data[0].academic_year_id;
      const previousAssignments = data
        .filter(a => a.academic_year_id === latestYearId)
        .filter(a => allowsSunday || a.day_of_week !== 'Dimanche');

      const newAssignmentsToAdd = previousAssignments.map(a => ({
        ...a,
        id: crypto.randomUUID(),
        academic_year_id: activeYearId,
        created_at: new Date().toISOString()
      }));

      setAssignments(prev => {
        const merged = [...prev];
        let addedCount = 0;
        newAssignmentsToAdd.forEach(newA => {
          const exists = merged.some(m => m.class_id === newA.class_id && m.subject_id === newA.subject_id && m.day_of_week === newA.day_of_week && m.start_time === newA.start_time);
          if (!exists) {
            merged.push(newA);
            addedCount++;
          }
        });
        
        if (addedCount > 0) {
          toast.success(`${addedCount} cours importés avec succès. N'oubliez pas d'enregistrer.`);
          setHasUnsavedChanges(true);
        } else {
          toast.info("Tous les cours précédents sont déjà présents.");
        }
        return merged;
      });
    } catch (err: any) {
      console.error(err);
      toast.error("Erreur lors de l'importation: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  if (loading) {
    return <div className="flex h-screen items-center justify-center flex-col gap-4">
      <Loader2 className="animate-spin text-indigo-600" size={64} />
      <p className="text-[10px] font-semibold text-gray-400  tracking-tight animate-pulse">Chargement RH...</p>
    </div>;
  }

  const legacySundayCount = !allowsSunday ? assignments.filter(a => a.day_of_week === 'Dimanche').length : 0;
  const registryTitle = isUniversity
    ? 'Registre des UE Attribuées'
    : isProfessional
      ? 'Registre des Modules Attribués'
      : 'Registre des Cours Attribués';
  const showCampusOnRows = Boolean(campuses && campuses.length > 1 && !currentCampusId);

  return (
    <div className="max-w-7xl mx-auto space-y-3 sm:space-y-3.5 animate-in fade-in duration-300 pb-8">

      {/* En-tête Exécutif Compact */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs px-3.5 py-2.5 sm:px-4 sm:py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
        {/* Profil & Navigation */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/personnel')}
            className="p-2 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-xl border border-slate-200 active:scale-95 transition-all shrink-0 cursor-pointer"
            title="Retour au registre RH"
            aria-label="Retour au registre RH"
          >
            <ArrowLeft size={16} />
          </button>

          <div className="w-10 h-10 bg-indigo-600 text-white rounded-xl flex items-center justify-center font-bold text-base shrink-0">
            {staff?.last_name?.charAt(0) || 'E'}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight truncate">
                {staff ? formatStudentName(staff.last_name, staff.first_name).fullName : 'Chargement...'}
              </h2>
              <span className="text-[11px] font-semibold text-indigo-700 whitespace-nowrap">
                {staff?.role || terminology.teacher}
              </span>
              {hasUnsavedChanges && (
                <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md flex items-center gap-1 whitespace-nowrap">
                  <AlertTriangle size={10} /> Non enregistré
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500 flex-wrap">
              {staff?.id && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(staff.id);
                    toast.success("ID copié !");
                  }}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600 hover:text-indigo-700 transition-colors cursor-pointer"
                  title={`Copier l'ID complet : ${staff.id}`}
                >
                  <span>ID {staff.id.length > 14 ? `${staff.id.substring(0, 8)}...${staff.id.substring(staff.id.length - 4)}` : staff.id}</span>
                  <Copy size={10} />
                </button>
              )}
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-medium text-slate-600 whitespace-nowrap">{schoolTypeLabel}</span>
              {activeCampusLabel && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-600 whitespace-nowrap">
                    <Building2 size={10} className="text-amber-600 shrink-0" />
                    <span className="truncate max-w-[160px]">{activeCampusLabel}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* KPI Rémunération + Sélecteur de Session */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
          <div className="bg-slate-900 text-white px-3 py-1.5 rounded-xl flex items-center justify-between sm:justify-start gap-3 border border-slate-800">
            <div>
              <p className="text-[9px] font-semibold text-slate-400 tracking-wide">Salaire est. / mois</p>
              <p className="text-xs sm:text-sm font-extrabold font-mono tabular-nums text-emerald-400 leading-tight whitespace-nowrap">
                {projectedMonthlyIncome.toLocaleString('fr-FR')} <span className="text-[10px] text-slate-400 font-normal">HTG</span>
              </p>
            </div>
            <div className="h-6 w-px bg-slate-700/80" />
            <div>
              <p className="text-[9px] font-semibold text-slate-400 tracking-wide">Volume</p>
              <p className="text-xs font-bold font-mono tabular-nums text-slate-100 flex items-center gap-1 leading-tight whitespace-nowrap">
                <Clock size={11} className="text-indigo-400 shrink-0" /> {weeklyHours}h/sem
              </p>
            </div>
          </div>

          <div className="min-w-0 sm:min-w-[195px]">
            <AcademicSessionPill
              academicYears={allAcademicYears}
              selectedYearId={selectedYearId || ''}
              onSelectYear={(yearId) => handleYearSwitch(yearId)}
              variant="pill"
              size="sm"
              colorScheme="indigo"
              labelPrefix="Session :"
              portal={true}
            />
          </div>
        </div>
      </div>

      {/* Bandeau Mode Préparation d'Année */}
      {selectedYearId && (() => {
        const selObj = allAcademicYears.find(y => y.id === selectedYearId);
        if (!selObj) return null;
        const isPrep = selObj.status === 'FUTURE' || selObj.status === 'PREPARATION';
        if (!isPrep) return null;
        return (
          <div className="bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl text-amber-900 flex items-center gap-2 text-xs">
            <Sparkles className="text-amber-600 shrink-0" size={14} />
            <p className="min-w-0">
              <span className="font-bold">Mode préparation ({selObj.label}) : </span>
              <span className="font-medium">Planning configuré à l'avance pour cette {terminology.academicYear.toLowerCase()}.</span>
            </p>
          </div>
        );
      })()}

      {/* Alerte explicite si un chargement de données échoue (jamais masqué comme "Non configuré") */}
      {dataLoadError && (
        <div className="bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <AlertCircle className="text-rose-600 shrink-0 mt-0.5 sm:mt-0" size={14} />
            <p className="min-w-0 font-medium">{dataLoadError}</p>
          </div>
          <button
            type="button"
            onClick={() => initModule()}
            className="px-2.5 py-1 bg-white hover:bg-rose-100 text-rose-700 font-bold text-[11px] rounded-lg border border-rose-200 flex items-center gap-1.5 shrink-0 self-start sm:self-auto cursor-pointer transition-colors"
          >
            <RefreshCw size={12} /> Réessayer
          </button>
        </div>
      )}

      {/* Alerte défensive si des créneaux Dimanche existants sont présents en établissement Classique */}
      {legacySundayCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl text-amber-900 flex items-center gap-2 text-xs">
          <AlertTriangle className="text-amber-600 shrink-0" size={14} />
          <p className="min-w-0">
            <span className="font-bold">{legacySundayCount} affectation{legacySundayCount > 1 ? 's' : ''} le dimanche détectée{legacySundayCount > 1 ? 's' : ''} : </span>
            <span className="font-medium">En cycle classique, déplacez-la vers un créneau du lundi au samedi.</span>
          </p>
        </div>
      )}

      {/* Grille Principale 2 Colonnes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-start">

        {/* Colonne Gauche : Formulaire Compact */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 self-start">
          <div className={`p-3.5 sm:p-4 rounded-2xl border transition-colors space-y-2.5 ${
            editingId
              ? 'bg-indigo-50/60 border-indigo-300 shadow-xs'
              : 'bg-white border-slate-200/90 shadow-2xs'
          }`}>
            {/* Titre du Formulaire */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  editingId ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-600 border border-indigo-100'
                }`}>
                  {editingId ? <RefreshCw size={15} /> : <Plus size={16} />}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
                    {editingId ? "Modifier l'affectation" : sessionUnitNew}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {editingId ? 'Ajustez le créneau puis validez' : `${terminology.class}, ${terminology.subject.toLowerCase()} et horaire`}
                  </p>
                </div>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <X size={12} /> Annuler
                </button>
              )}
            </div>

            {/* Alerte unique et compacte en cas de conflit */}
            {activeConflict && (
              <div className={`p-2.5 rounded-xl border text-xs space-y-1.5 animate-in fade-in duration-150 ${
                activeConflict.type === 'teacher'
                  ? 'bg-rose-50 border-rose-200 text-rose-950'
                  : activeConflict.type === 'class'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : activeConflict.type === 'time_order' || activeConflict.type === 'duration'
                  ? 'bg-orange-50 border-orange-200 text-orange-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}>
                <div className="flex items-start gap-2">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-600" />
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="font-bold text-[11px] leading-snug">{activeConflict.title}</p>
                    <p className="text-[11px] text-slate-700 leading-snug">{activeConflict.message}</p>
                  </div>
                </div>
                {activeConflict.suggestedStart && activeConflict.suggestedEnd && (
                  <button
                    type="button"
                    onClick={() => applySuggestedSlot(activeConflict.suggestedStart!, activeConflict.suggestedEnd!, activeConflict.suggestedDay)}
                    className="w-full py-1.5 px-2.5 bg-white hover:bg-indigo-50 text-indigo-700 font-bold text-[11px] rounded-lg border border-indigo-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles size={12} />
                    {activeConflict.type === 'time_order'
                      ? `Inverser (${activeConflict.suggestedStart} – ${activeConflict.suggestedEnd})`
                      : `Décaler à ${activeConflict.suggestedStart} – ${activeConflict.suggestedEnd}`}
                  </button>
                )}
              </div>
            )}

            {/* Champs du Formulaire */}
            <div className="space-y-2.5">
              {/* 1. Classe / Promotion / Formation */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <Layers size={12} className="text-indigo-600 shrink-0" />
                    {terminology.class} <span className="text-rose-500">*</span>
                  </label>
                  {availableClasses.length > 0 && (
                    <span className="text-[10px] font-medium text-slate-500 tabular-nums whitespace-nowrap">
                      {availableClasses.length} éligible{availableClasses.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <ClassSelectorPill
                  classes={classSelectorItems}
                  selectedClassId={newAssignment.class_id}
                  onSelectClass={(id) => {
                    setNewAssignment(prev => ({ ...prev, class_id: id, subject_id: '' }));
                    setAllowAllSubjects(false);
                    setFormError(null);
                  }}
                  allowAll={false}
                  emptyLabel={`Choisir un(e) ${terminology.class.toLowerCase()}`}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  labelPrefix=""
                  className="w-full"
                  portal={true}
                />
                {availableClasses.length === 0 && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Aucun(e) {terminology.student.toLowerCase()} inscrit(e) pour cette session.
                  </p>
                )}
              </div>

              {/* 2. Matière / Module / UE */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <BookOpen size={12} className="text-indigo-600 shrink-0" />
                    {terminology.subject} <span className="text-rose-500">*</span>
                  </label>
                  {newAssignment.class_id && (
                    <span className={`text-[10px] font-semibold tabular-nums whitespace-nowrap ${
                      dataLoadError
                        ? 'text-rose-700'
                        : affiliatedSubjects.length > 0
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                    }`}>
                      {dataLoadError
                        ? 'Erreur chargement'
                        : affiliatedSubjects.length > 0
                          ? `${affiliatedSubjects.length} au programme`
                          : 'Non configuré'}
                    </span>
                  )}
                </div>
                <SubjectSelectorPill
                  subjects={subjectSelectorItems}
                  selectedSubjectId={newAssignment.subject_id}
                  onSelectSubject={(id) => {
                    setNewAssignment(prev => ({ ...prev, subject_id: id }));
                    setFormError(null);
                  }}
                  allowAll={false}
                  emptyLabel={!newAssignment.class_id
                    ? `Sélectionnez d'abord un(e) ${terminology.class.toLowerCase()}`
                    : dataLoadError
                      ? 'Erreur de chargement'
                      : affiliatedSubjects.length === 0 && !allowAllSubjects
                        ? (otherSubjects.length > 0 ? 'Choisir (hors programme)' : `Aucun(e) ${terminology.subject.toLowerCase()} disponible`)
                        : 'Choisir au programme'}
                  variant="field"
                  size="sm"
                  colorScheme="indigo"
                  labelPrefix=""
                  itemLabel={isUniversity ? 'UE' : isProfessional ? 'module' : 'matière'}
                  itemLabelPlural={isUniversity ? 'UE' : isProfessional ? 'modules' : 'matières'}
                  coefLabel={terminology.creditsOrCoef}
                  className="w-full"
                  disabled={!newAssignment.class_id}
                  title={!newAssignment.class_id ? `Sélectionnez d'abord un(e) ${terminology.class.toLowerCase()}` : `Choisir un(e) ${terminology.subject.toLowerCase()}`}
                  portal={true}
                />
                {newAssignment.class_id && (
                  <div className="flex items-center justify-between gap-2 text-[10px] flex-wrap">
                    {dataLoadError ? (
                      <button
                        type="button"
                        onClick={() => initModule()}
                        className="text-rose-700 font-semibold hover:underline cursor-pointer"
                      >
                        Recharger la liste
                      </button>
                    ) : affiliatedSubjects.length === 0 ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-amber-700 font-medium truncate">Aucun programme défini.</span>
                        <button
                          type="button"
                          onClick={() => navigate('/classes')}
                          className="text-indigo-600 font-semibold hover:text-indigo-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Configurer
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-500 truncate">
                        {allowAllSubjects ? 'Catalogue général débloqué' : 'Restreint au programme'}
                      </span>
                    )}
                    {!dataLoadError && otherSubjects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAllowAllSubjects(prev => !prev);
                          if (affiliatedSubjects.length > 0) {
                            setNewAssignment(p => ({ ...p, subject_id: '' }));
                          }
                        }}
                        className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {allowAllSubjects ? 'Restreindre' : '+ Hors programme'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Jour de cours (Lun-Sam Classique / Lun-Dim Pro & Universitaire) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <Calendar size={12} className="text-indigo-600 shrink-0" />
                    Jour de cours <span className="text-rose-500">*</span>
                  </label>
                  <span className={`text-[10px] font-bold whitespace-nowrap ${
                    newAssignment.day === 'Dimanche' && !allowsSunday ? 'text-amber-700' : 'text-indigo-700'
                  }`}>
                    {newAssignment.day}
                  </span>
                </div>

                <div className={`grid gap-1 ${allowsSunday ? 'grid-cols-7' : 'grid-cols-6'}`}>
                  {activeDays.map(d => {
                    const isSelected = newAssignment.day === d;
                    const isWeekend = d === 'Dimanche' || d === 'Samedi';
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setSlotTouched(true);
                          setNewAssignment(prev => ({ ...prev, day: d }));
                          setFormError(null);
                        }}
                        className={`py-1.5 text-center text-[11px] font-bold rounded-lg transition-colors border whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : isWeekend
                              ? 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                        title={d}
                      >
                        {DAYS_SHORT[d] || d.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  {allowsSunday
                    ? `Lun–Dim autorisés (${schoolTypeLabel}).`
                    : 'Lun–Sam uniquement (dimanche exclu en cycle classique).'}
                </p>
                {!allowsSunday && editingId && newAssignment.day === 'Dimanche' && (
                  <p className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                    Ancien créneau le dimanche : sélectionnez un jour entre Lun et Sam.
                  </p>
                )}
              </div>

              {/* 4. Horaires & Durée */}
              <div className="bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <Clock size={12} className="text-indigo-600 shrink-0" />
                    Horaires
                  </span>
                  {currentSlotDuration && (
                    <span className={`text-[10px] font-bold font-mono tabular-nums whitespace-nowrap ${
                      currentSlotDuration.valid ? 'text-emerald-700' : 'text-rose-700'
                    }`}>
                      {currentSlotDuration.text}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1">
                  {QUICK_TIME_SLOTS.map(slot => {
                    const isSelected = newAssignment.start === slot.start && newAssignment.end === slot.end;
                    return (
                      <button
                        key={slot.label}
                        type="button"
                        onClick={() => {
                          setSlotTouched(true);
                          setNewAssignment(prev => ({ ...prev, start: slot.start, end: slot.end }));
                          setFormError(null);
                        }}
                        className={`px-2 py-1 text-[10px] font-bold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-indigo-700'
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <div className="space-y-0.5">
                    <label htmlFor="start" className="text-[10px] font-semibold text-slate-500">Début</label>
                    <input
                      id="start"
                      type="time"
                      className={`w-full px-2.5 py-1.5 bg-white text-slate-900 border rounded-lg text-xs font-bold outline-none transition-colors font-mono tabular-nums ${
                        activeConflict?.type === 'teacher' || activeConflict?.type === 'class' || activeConflict?.type === 'time_order'
                          ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-500/10'
                          : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/10'
                      }`}
                      value={newAssignment.start}
                      onChange={e => { setSlotTouched(true); setNewAssignment(prev => ({ ...prev, start: e.target.value })); setFormError(null); }}
                    />
                  </div>
                  <div className="space-y-0.5">
                    <label htmlFor="end" className="text-[10px] font-semibold text-slate-500">Fin</label>
                    <input
                      id="end"
                      type="time"
                      className={`w-full px-2.5 py-1.5 bg-white text-slate-900 border rounded-lg text-xs font-bold outline-none transition-colors font-mono tabular-nums ${
                        activeConflict?.type === 'teacher' || activeConflict?.type === 'class' || activeConflict?.type === 'time_order'
                          ? 'border-rose-400 focus:border-rose-600 focus:ring-2 focus:ring-rose-500/10'
                          : 'border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/10'
                      }`}
                      value={newAssignment.end}
                      onChange={e => { setSlotTouched(true); setNewAssignment(prev => ({ ...prev, end: e.target.value })); setFormError(null); }}
                    />
                  </div>
                </div>
              </div>

              {/* 5. Taux Horaire */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="hourly_rate" className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                    <TrendingUp size={12} className="text-emerald-600 shrink-0" />
                    Taux horaire spécifique
                  </label>
                  {staff?.pay_type === 'Horaire' && staff?.amount && Number(staff.amount) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewAssignment(prev => ({ ...prev, hourly_rate: String(staff.amount) }));
                        setFormError(null);
                      }}
                      className="text-[10px] font-semibold text-emerald-700 hover:text-emerald-900 hover:underline whitespace-nowrap cursor-pointer tabular-nums"
                    >
                      Base ({Number(staff.amount).toLocaleString('fr-FR')} HTG)
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="hourly_rate"
                    type="number"
                    step="0.01"
                    className="w-full px-3 pr-14 py-1.5 bg-emerald-50/50 border border-emerald-200 rounded-lg text-xs font-extrabold text-emerald-950 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/10 transition-colors font-mono tabular-nums"
                    value={newAssignment.hourly_rate}
                    onChange={e => { setNewAssignment(prev => ({ ...prev, hourly_rate: e.target.value })); setFormError(null); }}
                    placeholder={staff?.pay_type === 'Horaire' ? (staff?.amount?.toString() || '0.00') : '0.00'}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-800 pointer-events-none">
                    HTG/h
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  {staff?.pay_type === 'Horaire'
                    ? `Vide = taux standard (${Number(staff?.amount || 0).toLocaleString('fr-FR')} HTG/h).`
                    : `0 si déjà couvert par le salaire fixe (${Number(staff?.amount || 0).toLocaleString('fr-FR')} HTG).`}
                </p>
              </div>

              {/* Bouton d'action principal */}
              <button
                onClick={handleProcessAssignment}
                type="button"
                disabled={!!activeConflict || !newAssignment.class_id || !newAssignment.subject_id || isSaving || (!allowsSunday && newAssignment.day === 'Dimanche')}
                className={`w-full py-2.5 px-3 rounded-xl font-bold text-xs tracking-tight transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeConflict
                    ? 'bg-rose-50 text-rose-700 border border-rose-200 cursor-not-allowed'
                    : (!newAssignment.class_id || !newAssignment.subject_id || (!allowsSunday && newAssignment.day === 'Dimanche'))
                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                    : editingId
                    ? 'bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer'
                    : 'bg-slate-900 text-white hover:bg-slate-800 cursor-pointer'
                }`}
              >
                {activeConflict ? (
                  <>
                    <AlertTriangle size={14} className="shrink-0" />
                    <span className="truncate">Conflit détecté — ajustez le créneau</span>
                  </>
                ) : !newAssignment.class_id ? (
                  <>
                    <Layers size={14} className="shrink-0" />
                    <span className="truncate">Choisir un(e) {terminology.class.toLowerCase()}</span>
                  </>
                ) : !newAssignment.subject_id ? (
                  <>
                    <BookOpen size={14} className="shrink-0" />
                    <span className="truncate">Choisir un(e) {terminology.subject.toLowerCase()}</span>
                  </>
                ) : editingId ? (
                  <>
                    <RefreshCw size={14} className="shrink-0" />
                    <span>Valider la modification</span>
                  </>
                ) : (
                  <>
                    <Plus size={14} className="shrink-0" />
                    <span>Ajouter au planning</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Colonne Droite : Registre des Affectations */}
        <div className="lg:col-span-7 min-w-0">
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
            {/* En-tête Registre */}
            <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-lg flex items-center justify-center shrink-0">
                  <Calendar size={15} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-slate-900 tracking-tight text-sm truncate">{registryTitle}</h3>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {assignments.length} affectation{assignments.length > 1 ? 's' : ''} · {weeklyHours}h/semaine
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                {canShowImportButton && (
                  <button
                    type="button"
                    onClick={openImportModal}
                    disabled={isSaving}
                    className="px-3 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold text-[11px] rounded-lg hover:bg-indigo-100 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={isSaving ? 'animate-spin' : ''} />
                    Importer session préc.
                  </button>
                )}
                <span className="bg-slate-900 text-white px-2.5 py-1 rounded-lg font-mono tabular-nums font-bold text-[11px] flex items-center gap-1 whitespace-nowrap">
                  <Clock size={11} className="text-indigo-400" />
                  {weeklyHours}h / sem
                </span>
              </div>
            </div>

            {/* Vue Mobile & Tablette (Cartes Denses) */}
            <div className="md:hidden divide-y divide-slate-100">
              {assignments.map((a) => {
                const isBeingEdited = editingId === String(a.id);
                const isInvalidSunday = !allowsSunday && a.day_of_week === 'Dimanche';
                const matchedClass = showCampusOnRows ? allClasses.find(c => String(c.id) === String(a.class_id)) : null;
                const rowCampus = matchedClass?.campus_id ? campusNameById.get(matchedClass.campus_id) : null;
                const rateValue = Number(a.hourly_rate || (staff?.pay_type === 'Horaire' ? staff?.amount : 0) || 0);
                return (
                  <div
                    key={String(a.id)}
                    className={`p-3 space-y-2 transition-colors ${isBeingEdited ? 'bg-indigo-50/70' : isInvalidSunday ? 'bg-amber-50/50' : 'bg-white'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{a.subject_name}</p>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                          <Layers size={11} className="text-slate-400 shrink-0" />
                          <span>{a.class_name}{rowCampus ? ` · ${rowCampus}` : ''}</span>
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-bold text-slate-700 shrink-0">
                        {a.duration_hours}h
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-[11px] text-slate-600 flex-wrap">
                        <span className={`font-bold ${isInvalidSunday ? 'text-amber-700' : 'text-indigo-700'}`}>
                          {a.day_of_week}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono tabular-nums">
                          {(a.start_time || '').substring(0, 5)} – {(a.end_time || '').substring(0, 5)}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-mono tabular-nums font-semibold text-emerald-700">
                          {rateValue.toLocaleString('fr-FR')} HTG/h
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(a)}
                          className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                            isBeingEdited
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'text-amber-700 bg-amber-50 hover:bg-amber-100 border-amber-200/70'
                          }`}
                          aria-label={`Modifier ${a.subject_name}`}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => cloneAssignment(a)}
                          className="p-2 text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/70 rounded-lg transition-colors cursor-pointer"
                          aria-label={`Dupliquer ${a.subject_name}`}
                        >
                          <Copy size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAssignment(String(a.id))}
                          className="p-2 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200/70 rounded-lg transition-colors cursor-pointer"
                          aria-label={`Supprimer ${a.subject_name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isInvalidSunday && (
                      <p className="text-[10px] font-semibold text-amber-800 flex items-center gap-1">
                        <AlertTriangle size={11} /> Hors calendrier classique — à déplacer (Lun–Sam)
                      </p>
                    )}
                  </div>
                );
              })}

              {assignments.length === 0 && (
                <div className="px-4 py-10 text-center space-y-1.5">
                  <BookOpen size={30} className="mx-auto text-slate-300" />
                  <p className="font-bold text-slate-700 text-xs">Aucune affectation enregistrée</p>
                  <p className="text-[11px] text-slate-500">Utilisez le formulaire ci-dessus pour ajouter un créneau.</p>
                </div>
              )}
            </div>

            {/* Vue Desktop (Tableau Responsive avec Scroll Automatique) */}
            <div className="hidden md:block">
              <ResponsiveTableWrapper
                minWidth="min-w-[560px]"
                maxHeight="max-h-[60vh]"
                defaultScrollHeight
                className="rounded-none border-0"
              >
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-900 text-white text-[10px] font-bold uppercase tracking-wider">
                    <tr>
                      <th scope="col" className="px-3.5 py-2.5">Planning</th>
                      <th scope="col" className="px-3.5 py-2.5">{terminology.subject} & {terminology.class}</th>
                      <th scope="col" className="px-3 py-2.5 text-center">Volume</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Taux/h</th>
                      <th scope="col" className="px-3.5 py-2.5 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {assignments.map((a) => {
                      const isBeingEdited = editingId === String(a.id);
                      const isInvalidSunday = !allowsSunday && a.day_of_week === 'Dimanche';
                      const matchedClass = showCampusOnRows ? allClasses.find(c => String(c.id) === String(a.class_id)) : null;
                      const rowCampus = matchedClass?.campus_id ? campusNameById.get(matchedClass.campus_id) : null;
                      const rateValue = Number(a.hourly_rate || (staff?.pay_type === 'Horaire' ? staff?.amount : 0) || 0);
                      return (
                        <tr
                          key={String(a.id)}
                          className={`group transition-colors ${
                            isBeingEdited
                              ? 'bg-indigo-50/70'
                              : isInvalidSunday
                                ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className={`text-xs font-bold ${isInvalidSunday ? 'text-amber-700' : 'text-indigo-700'}`}>
                                {a.day_of_week}
                              </span>
                              {isInvalidSunday && (
                                <span
                                  className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded"
                                  title="Le dimanche n'est pas autorisé en cycle classique"
                                >
                                  Hors cycle
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                              {(a.start_time || '').substring(0, 5)} – {(a.end_time || '').substring(0, 5)}
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-700 transition-colors">
                              {a.subject_name}
                            </p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Layers size={11} className="text-slate-400 shrink-0" />
                              <span className="truncate">{a.class_name}{rowCampus ? ` · ${rowCampus}` : ''}</span>
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span className="text-xs font-bold text-slate-700 font-mono tabular-nums">
                              {a.duration_hours}h
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <span className={`text-xs font-bold font-mono tabular-nums ${
                              rateValue > 0 ? 'text-emerald-700' : 'text-slate-400'
                            }`}>
                              {rateValue.toLocaleString('fr-FR')} <span className="text-[10px] font-normal opacity-75">HTG</span>
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEdit(a)}
                                className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                  isBeingEdited
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'text-amber-700 bg-amber-50 hover:bg-amber-500 hover:text-white border-amber-200/70'
                                }`}
                                title="Modifier"
                                aria-label={`Modifier ${a.subject_name}`}
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => cloneAssignment(a)}
                                className="p-1.5 text-indigo-600 bg-indigo-50 hover:bg-indigo-600 hover:text-white border border-indigo-200/70 rounded-lg transition-colors cursor-pointer"
                                title="Dupliquer dans le formulaire"
                                aria-label={`Dupliquer ${a.subject_name}`}
                              >
                                <Copy size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeAssignment(String(a.id))}
                                className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white border border-rose-200/70 rounded-lg transition-colors cursor-pointer"
                                title="Supprimer"
                                aria-label={`Supprimer ${a.subject_name}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {assignments.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center">
                          <BookOpen size={32} className="mx-auto mb-2 text-slate-300" />
                          <p className="font-bold text-slate-700 text-xs mb-0.5">Aucune affectation enregistrée</p>
                          <p className="text-[11px] text-slate-500">Utilisez le formulaire ci-contre pour ajouter un créneau.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </ResponsiveTableWrapper>
            </div>

            {/* Pied de page Registre */}
            <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-h-[20px]">
                {saveStatus === 'success' && (
                  <span className="text-emerald-700 font-bold text-xs flex items-center gap-1.5">
                    <CheckCircle2 size={14} /> Enregistré avec succès
                  </span>
                )}
                {saveStatus === 'error' && (
                  <span className="text-rose-600 font-bold text-xs flex items-center gap-1.5">
                    <AlertTriangle size={14} /> Échec de l'enregistrement
                  </span>
                )}
                {saveStatus === 'idle' && hasUnsavedChanges && (
                  <span className="text-amber-700 font-semibold text-xs">
                    Modifications en attente de sauvegarde
                  </span>
                )}
              </div>

              <button
                disabled={isSaving || (!hasUnsavedChanges && assignments.length > 0 && saveStatus !== 'error')}
                onClick={handleSaveAll}
                type="button"
                className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                  hasUnsavedChanges
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 disabled:pointer-events-none'
                }`}
              >
                {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>
                  {isSaving
                    ? 'Enregistrement...'
                    : hasUnsavedChanges
                      ? 'Enregistrer les affectations'
                      : 'Affectations enregistrées'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modal d'Importation des Cours / Modules / UE */}
      <Modal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title={
          <div className="flex items-center gap-2.5 text-slate-900">
            <div className="p-2 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded-xl">
              <Copy size={18} />
            </div>
            <div className="text-left">
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight">Importation de {sessionUnitPlural}</h3>
              <p className="text-[11px] font-medium text-slate-500">
                Copie vérifiée d'une session vers une autre
              </p>
            </div>
          </div>
        }
        hideDefaultActions
        containerClassName="rounded-2xl max-w-2xl"
        contentClassName="p-4 sm:p-5"
      >
        <div className="space-y-3.5 text-left">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-100 space-y-1.5">
              <label htmlFor="modal_target_year" className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider block">
                Session cible
              </label>
              <select
                id="modal_target_year"
                value={selectedYearId || ''}
                onChange={(e) => {
                  const newTargetId = e.target.value;
                  setSelectedYearId(newTargetId);
                  setActiveYearId(newTargetId);
                  const otherOpts = allAcademicYears.filter(y => y.id !== newTargetId);
                  const newSrcId = otherOpts.find(y => y.id === sourceYearId)?.id || otherOpts[0]?.id;
                  if (newSrcId) {
                    setSourceYearId(newSrcId);
                    analyzeSourceAssignments(newSrcId, newTargetId);
                  }
                }}
                className="w-full bg-white text-slate-900 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-indigo-200 outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
              >
                {allAcademicYears.map(y => {
                  const isAct = y.is_active || y.status === 'ACTIVE';
                  const isPrep = y.status === 'FUTURE' || y.status === 'PREPARATION';
                  const statusLabel = isAct ? 'Active' : isPrep ? 'En préparation' : 'Passée';
                  return (
                    <option key={y.id} value={y.id}>
                      {y.label} ({statusLabel})
                    </option>
                  );
                })}
              </select>
              <p className="text-[10px] text-indigo-700 font-medium flex items-center gap-1">
                <ShieldCheck size={11} /> Isolé par établissement
              </p>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
              <label htmlFor="modal_source_year" className="text-[10px] font-bold text-slate-600 uppercase tracking-wider block">
                Session source
              </label>
              <select
                id="modal_source_year"
                value={sourceYearId}
                onChange={(e) => {
                  setSourceYearId(e.target.value);
                  analyzeSourceAssignments(e.target.value, selectedYearId || undefined);
                }}
                className="w-full bg-white text-slate-900 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
              >
                {allAcademicYears
                  .filter(y => y.id !== selectedYearId)
                  .map(y => {
                    const isAct = y.is_active || y.status === 'ACTIVE';
                    const isPrep = y.status === 'FUTURE' || y.status === 'PREPARATION';
                    const statusLabel = isAct ? 'Active' : isPrep ? 'En préparation' : 'Passée';
                    return (
                      <option key={y.id} value={y.id}>
                        {y.label} ({statusLabel})
                      </option>
                    );
                  })}
              </select>
              <p className="text-[10px] text-slate-500 font-medium">
                Calendrier cible : {allowsSunday ? 'Lun–Dim' : 'Lun–Sam'}
              </p>
            </div>
          </div>

          {importLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5">
              <Loader2 size={28} className="animate-spin text-indigo-600" />
              <p className="text-xs font-semibold text-slate-500">Vérification des créneaux et doublons...</p>
            </div>
          ) : importAnalysis.length === 0 ? (
            <div className="p-5 bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-3 text-center">
              <Info size={26} className="mx-auto text-slate-400" />
              <div>
                <p className="text-xs font-bold text-slate-700">
                  Aucune affectation trouvée dans la session <span className="font-mono text-indigo-600">{allAcademicYears.find(y => y.id === sourceYearId)?.label}</span>.
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Vous pouvez inverser la source et la destination ci-dessous.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const newTargetId = sourceYearId;
                  const newSrcId = selectedYearId || '';
                  setSelectedYearId(newTargetId);
                  setActiveYearId(newTargetId);
                  setSourceYearId(newSrcId);
                  analyzeSourceAssignments(newSrcId, newTargetId);
                }}
                className="mx-auto px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowRightLeft size={13} />
                Inverser source et cible
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <p className="font-bold text-slate-600 tabular-nums">
                  {importAnalysis.length} élément{importAnalysis.length > 1 ? 's' : ''} détecté{importAnalysis.length > 1 ? 's' : ''}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const readyIds = importAnalysis.filter(a => a.status === 'ready').map(a => a.source.id);
                      setSelectedImportIds(readyIds);
                    }}
                    className="text-[11px] text-indigo-600 font-bold hover:underline cursor-pointer"
                  >
                    Tout prêts
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedImportIds([])}
                    className="text-[11px] text-slate-500 font-bold hover:underline cursor-pointer"
                  >
                    Aucun
                  </button>
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                {importAnalysis.map((item) => {
                  const src = item.source;
                  const isChecked = selectedImportIds.includes(src.id);
                  const isReady = item.status === 'ready';

                  return (
                    <div
                      key={src.id}
                      onClick={() => {
                        if (!isReady) return;
                        setSelectedImportIds(prev =>
                          prev.includes(src.id) ? prev.filter(id => id !== src.id) : [...prev, src.id]
                        );
                      }}
                      className={`p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                        !isReady
                          ? 'bg-slate-50/70 border-slate-200 opacity-70 cursor-not-allowed'
                          : isChecked
                            ? 'bg-indigo-50/70 border-indigo-200 cursor-pointer'
                            : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isReady}
                          onChange={() => {}}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{src.subject_name}</p>
                          <p className="text-[11px] text-slate-500 font-medium truncate">
                            {src.class_name} · {src.day_of_week} ({(src.start_time || '').substring(0, 5)}–{(src.end_time || '').substring(0, 5)})
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 text-[10px] font-bold whitespace-nowrap">
                        {item.status === 'ready' && <span className="text-emerald-700">Importable</span>}
                        {item.status === 'invalid_tenant' && <span className="text-rose-700" title={item.statusMessage}>Autre école</span>}
                        {item.status === 'invalid_day' && <span className="text-amber-700" title={item.statusMessage}>Dimanche exclu</span>}
                        {item.status === 'duplicate' && <span className="text-slate-500">Déjà présent</span>}
                        {item.status === 'time_conflict' && <span className="text-rose-700" title={item.statusMessage}>Conflit horaire</span>}
                        {item.status === 'class_missing' && <span className="text-amber-700">{terminology.class} absente</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsImportModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={selectedImportIds.length === 0 || importLoading}
              onClick={handleExecuteImport}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
            >
              <Copy size={13} />
              Importer ({selectedImportIds.length})
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal de Confirmation Changement de Session sans window.confirm */}
      <Modal
        isOpen={Boolean(pendingYearSwitchId)}
        onClose={() => setPendingYearSwitchId(null)}
        title={
          <div className="flex items-center gap-2 text-amber-800">
            <AlertTriangle size={18} className="text-amber-600 shrink-0" />
            <h3 className="text-sm font-extrabold">Modifications non enregistrées</h3>
          </div>
        }
        hideDefaultActions
        containerClassName="rounded-2xl max-w-md"
        contentClassName="p-4 sm:p-5"
      >
        <div className="space-y-4 text-left">
          <p className="text-xs text-slate-600 leading-relaxed">
            Vous avez des affectations modifiées sur la session actuelle. Changer de {terminology.academicYear.toLowerCase()} maintenant annulera ces modifications locales.
          </p>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPendingYearSwitchId(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Rester ici
            </button>
            <button
              type="button"
              onClick={() => pendingYearSwitchId && applyYearSwitch(pendingYearSwitchId)}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Changer sans enregistrer
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default StaffAssignmentView;
