import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../supabase';
import { UserProfile } from '../types';
import {
  CheckCircle2, XCircle, Clock, AlertCircle,
  FileText, Check, ChevronRight, User, Building2,
  FileCheck2, UserCheck, Search, ShieldCheck,
  AlertTriangle, MapPin, Phone, UserX, ExternalLink,
  CheckSquare, Square, RefreshCw, X, UserPlus, Users
} from 'lucide-react';
import { toast } from 'sonner';
import { useSchool } from '../contexts/SchoolContext';
import { AuditLogger } from '../utils/auditLogger';
import {
  getDocumentDefinitionsForSchoolType,
  normalizeStudentDocuments
} from '../utils/documentRequirements';
import { syncStudentBaseClassIfActiveYear } from '../utils/studentClassSync';
import {
  formatLocalDate,
  parseLocalDate,
  formatStudentName
} from '../utils/formatters';
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';

interface ValidationListProps {
  user: UserProfile;
}

const PENDING_STUDENT_STATUSES = [
  'PENDING_VALIDATION',
  'En attente',
  'EN_ATTENTE',
  'PENDING',
  'En Attente',
  'En attente validation'
];

const PENDING_ENROLLMENT_STATUSES = [
  'PENDING_VALIDATION',
  'EN_ATTENTE',
  'PENDING'
];

/**
 * Construit un complément grammatical naturel ("de l'élève", "de l'étudiant", "du stagiaire", "de la candidate").
 */
const formatOfTerm = (term?: string): string => {
  const clean = (term || 'élève').trim();
  const lower = clean.toLowerCase();
  if (/^[aeiouyéèêëàâîïôûùh]/i.test(lower)) {
    return `de l'${lower}`;
  }
  return `du ${lower}`;
};

const getSchoolTypeBadge = (schoolType?: string): string => {
  if (schoolType === 'UNIVERSITY') return 'Université';
  if (schoolType === 'PROFESSIONAL') return 'Institut Pro';
  return 'Scolaire';
};

const getStudentAgeLabel = (student: any): string => {
  const rawDob = student?.dob || student?.date_of_birth;
  const birth = parseLocalDate(rawDob);
  if (!birth) return '—';
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const monthDiff = now.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.getDate())) {
    age -= 1;
  }
  return age >= 0 ? `${age} ans` : '—';
};

const getDaysWaiting = (dateStr?: string): number => {
  const created = parseLocalDate(dateStr);
  if (!created) return 0;
  const diffDays = Math.floor((Date.now() - created.getTime()) / (1000 * 3600 * 24));
  return Math.max(0, diffDays);
};

const ValidationList: React.FC<ValidationListProps> = ({ user }) => {
  const { campuses, currentCampusId, school, terminology, activeAcademicYear } = useSchool();
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | 'URGENT'>('ALL');

  // Isolation multi-campus stricte
  const isCampusLocked = Boolean(user.campus_id);
  const hasMultipleCampuses = Boolean(campuses && campuses.length > 1);
  const [selectedCampus, setSelectedCampus] = useState<string>(
    user.campus_id || currentCampusId || 'ALL'
  );

  // Synchronise le filtre campus avec le contexte (et réinitialise à 'ALL' si dé-sélectionné)
  useEffect(() => {
    if (user.campus_id) {
      setSelectedCampus(user.campus_id);
    } else {
      setSelectedCampus(currentCampusId || 'ALL');
    }
  }, [user.campus_id, currentCampusId]);

  // États modales & actions
  const [reviewingStudent, setReviewingStudent] = useState<any | null>(null);
  const [confirmIncomplete, setConfirmIncomplete] = useState(false);
  const [rejectingStudent, setRejectingStudent] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectionCustomNote, setRejectionCustomNote] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Définitions dynamiques des pièces justificatives selon le type d'école
  const docDefs = useMemo(() => {
    return getDocumentDefinitionsForSchoolType(school?.school_type, school?.global_settings);
  }, [school?.school_type, school?.global_settings]);

  const initialChecklist = useMemo(() => {
    const list: Record<string, boolean> = {};
    docDefs.forEach(def => {
      list[def.id] = false;
    });
    return list;
  }, [docDefs]);

  const [checklist, setChecklist] = useState<Record<string, boolean>>(initialChecklist);

  useEffect(() => {
    setChecklist(initialChecklist);
  }, [initialChecklist]);

  const fetchPendingStudents = useCallback(async () => {
    if (!user?.school_id) {
      setStudents([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // 1. Dossiers directement marqués en attente dans students (strictement scopé school_id)
      const { data: directPending, error: directErr } = await supabase
        .from('students')
        .select(`
          *,
          class:classes(id, name, campus_id, level)
        `)
        .eq('school_id', user.school_id)
        .in('status', PENDING_STUDENT_STATUSES)
        .order('created_at', { ascending: false });

      if (directErr) {
        console.warn('Direct pending query warning:', directErr);
      }

      // 2. Recoupement avec enrollments (strictement scopé school_id)
      const { data: pendingEnrollments } = await supabase
        .from('enrollments')
        .select('id, student_id, academic_year_id, status, class_id')
        .eq('school_id', user.school_id)
        .in('status', PENDING_ENROLLMENT_STATUSES);

      const pendingEnrollmentByStudent = new Map<string, any>();
      (pendingEnrollments || []).forEach(enr => {
        if (enr.student_id && !pendingEnrollmentByStudent.has(enr.student_id)) {
          pendingEnrollmentByStudent.set(enr.student_id, enr);
        }
      });

      const combinedMap = new Map<string, any>();
      (directPending || []).forEach(st => {
        combinedMap.set(st.id, {
          ...st,
          _pendingEnrollment: pendingEnrollmentByStudent.get(st.id) || null
        });
      });

      if (pendingEnrollments && pendingEnrollments.length > 0) {
        const missingIds = Array.from(
          new Set(
            pendingEnrollments
              .map(e => e.student_id)
              .filter(id => id && !combinedMap.has(id))
          )
        );

        if (missingIds.length > 0) {
          const { data: additionalStudents } = await supabase
            .from('students')
            .select(`
              *,
              class:classes(id, name, campus_id, level)
            `)
            .eq('school_id', user.school_id)
            .in('id', missingIds);

          (additionalStudents || []).forEach(st => {
            if (st.status !== 'Inactif' && st.status !== 'REJETE' && st.status !== 'Rejeté') {
              combinedMap.set(st.id, {
                ...st,
                _pendingEnrollment: pendingEnrollmentByStudent.get(st.id) || null
              });
            }
          });
        }
      }

      const finalList = Array.from(combinedMap.values()).sort((a, b) => {
        const tA = parseLocalDate(a.created_at)?.getTime() || 0;
        const tB = parseLocalDate(b.created_at)?.getTime() || 0;
        return tB - tA;
      });

      setStudents(finalList);
    } catch (error) {
      console.error('Erreur lors de la récupération des dossiers:', error);
      toast.error('Impossible de charger les dossiers en attente');
    } finally {
      setLoading(false);
    }
  }, [user?.school_id]);

  useEffect(() => {
    fetchPendingStudents();
  }, [fetchPendingStudents, user?.campus_id]);

  // Comptage des pièces validées pour un dossier
  const getStudentDocProgress = useCallback(
    (student: any) => {
      const total = docDefs.length;
      if (total === 0) return { validated: 0, total: 0, pct: 100 };
      const normalized = normalizeStudentDocuments(
        student?.submitted_documents,
        school?.school_type,
        school?.global_settings
      );
      const validated = docDefs.reduce((acc, def) => {
        return acc + (normalized[def.id]?.status === 'VALIDE' ? 1 : 0);
      }, 0);
      return {
        validated,
        total,
        pct: Math.round((validated / total) * 100)
      };
    },
    [docDefs, school?.school_type, school?.global_settings]
  );

  // Filtrage multi-campus & recherche
  const campusScopedStudents = useMemo(() => {
    const targetCampus = isCampusLocked ? user.campus_id : selectedCampus;
    return students.filter(student => {
      if (targetCampus && targetCampus !== 'ALL') {
        const studentCampus = student.campus_id || student.class?.campus_id;
        if (studentCampus && studentCampus !== targetCampus) return false;
        if (!studentCampus && isCampusLocked && user.campus_id !== campuses?.[0]?.id) {
          return false;
        }
      }
      return true;
    });
  }, [students, selectedCampus, isCampusLocked, user.campus_id, campuses]);

  const kpis = useMemo(() => {
    const total = campusScopedStudents.length;
    const urgent = campusScopedStudents.filter(s => getDaysWaiting(s.created_at) >= 3).length;
    return { total, urgent };
  }, [campusScopedStudents]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return campusScopedStudents.filter(student => {
      if (urgencyFilter === 'URGENT' && getDaysWaiting(student.created_at) < 3) {
        return false;
      }
      if (!q) return true;
      const fullName = `${student.first_name || ''} ${student.last_name || ''}`.toLowerCase();
      const reverseName = `${student.last_name || ''} ${student.first_name || ''}`.toLowerCase();
      const code = (student.matricule || student.reference_number || '').toLowerCase();
      const parentName = (student.parent_name || '').toLowerCase();
      const phone = (student.parent_phone || student.phone || '').toLowerCase();
      const className = (student.class?.name || '').toLowerCase();
      return (
        fullName.includes(q) ||
        reverseName.includes(q) ||
        code.includes(q) ||
        parentName.includes(q) ||
        phone.includes(q) ||
        className.includes(q)
      );
    });
  }, [campusScopedStudents, searchTerm, urgencyFilter]);

  // Progression live de la checklist dans la modale d'examen
  const checklistStats = useMemo(() => {
    const total = docDefs.length;
    const checked = docDefs.reduce((acc, def) => acc + (checklist[def.id] ? 1 : 0), 0);
    const mandatoryTotal = docDefs.filter(d => d.required).length;
    const mandatoryChecked = docDefs.filter(d => d.required && checklist[d.id]).length;
    return {
      total,
      checked,
      unchecked: total - checked,
      mandatoryTotal,
      mandatoryChecked,
      allChecked: total > 0 ? checked === total : true,
      pct: total > 0 ? Math.round((checked / total) * 100) : 100
    };
  }, [docDefs, checklist]);

  const handleValidate = async (student: any, force = false) => {
    if (!checklistStats.allChecked && !force) {
      setConfirmIncomplete(true);
      return;
    }

    setActionLoading(true);
    try {
      const currentDocs = student.submitted_documents ? { ...student.submitted_documents } : {};
      const updatedDocs: Record<string, any> = {};

      docDefs.forEach(def => {
        const isChecked = !!checklist[def.id];
        updatedDocs[def.id] = {
          name: def.name,
          status: isChecked ? 'VALIDE' : 'EN_ATTENTE',
          notes: currentDocs[def.id]?.notes || '',
          file_url: currentDocs[def.id]?.file_url || currentDocs[def.id]?.url || null,
          updated_at: new Date().toISOString(),
          updated_by: user.full_name || user.email
        };
      });

      // 1. Mise à jour du dossier élève/étudiant (strictement scopé school_id)
      const { error: studentError } = await supabase
        .from('students')
        .update({
          status: 'Actif',
          submitted_documents: updatedDocs
        })
        .eq('id', student.id)
        .eq('school_id', user.school_id);

      if (studentError) throw studentError;

      // 2. Activation de l'inscription ciblée (strictement scopé school_id)
      const { data: studentEnrollments } = await supabase
        .from('enrollments')
        .select('id, status, academic_year_id, class_id, created_at')
        .eq('school_id', user.school_id)
        .eq('student_id', student.id)
        .order('created_at', { ascending: false });

      const activeYearId = activeAcademicYear?.id || null;
      const existingEnrollment =
        (student._pendingEnrollment?.id
          ? (studentEnrollments || []).find((e: any) => e.id === student._pendingEnrollment.id)
          : null) ||
        (activeYearId
          ? (studentEnrollments || []).find((e: any) => e.academic_year_id === activeYearId)
          : null) ||
        (studentEnrollments || [])[0] ||
        null;

      const resolvedClassId: string | null =
        existingEnrollment?.class_id || student.class_id || student.class?.id || null;
      let resolvedYearId: string | null = existingEnrollment?.academic_year_id || activeYearId;

      if (existingEnrollment) {
        await supabase
          .from('enrollments')
          .update({ status: 'ACTIVE' })
          .eq('id', existingEnrollment.id)
          .eq('school_id', user.school_id);
      } else if (activeYearId) {
        await supabase.from('enrollments').insert({
          school_id: user.school_id,
          student_id: student.id,
          academic_year_id: activeYearId,
          class_id: resolvedClassId,
          status: 'ACTIVE'
        });
        resolvedYearId = activeYearId;
      }

      // Synchronise students.class_id si l'inscription appartient à la session ACTIVE
      await syncStudentBaseClassIfActiveYear({
        studentId: student.id,
        schoolId: user.school_id,
        academicYearId: resolvedYearId,
        classId: resolvedClassId
      });

      const displayName = formatStudentName(student.last_name, student.first_name).fullName;

      AuditLogger.log({
        action: 'UPDATE',
        entity_id: student.id,
        entity_type: 'student',
        details: {
          name: displayName,
          status: 'Actif',
          operation: 'VALIDATE_STUDENT',
          school_id: user.school_id,
          campus_id: student.campus_id || student.class?.campus_id || null,
          validated_docs: checklistStats.checked,
          total_docs: checklistStats.total
        },
        school_id: user.school_id,
        user_id: user.id
      });

      toast.success(`Dossier de ${displayName} validé et activé !`);
      setConfirmIncomplete(false);
      setReviewingStudent(null);
      fetchPendingStudents();
    } catch (error) {
      console.error('Erreur lors de la validation:', error);
      toast.error('Erreur lors de la validation du dossier');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingStudent) return;
    const isOtherReason = rejectionReason === 'Autre (Préciser en note)';
    const finalReason = isOtherReason
      ? rejectionCustomNote.trim()
      : rejectionCustomNote.trim()
      ? `${rejectionReason} — ${rejectionCustomNote.trim()}`
      : rejectionReason.trim();

    if (!finalReason) {
      toast.error('Veuillez préciser le motif du rejet.');
      return;
    }

    setActionLoading(true);
    try {
      const dateNow = formatLocalDate(new Date(), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
      const rejectionStamp = `[Dossier Rejeté le ${dateNow} par ${user.full_name || user.email}. Motif: ${finalReason}]`;
      const updatedNotes = rejectingStudent.notes
        ? `${rejectingStudent.notes}\n${rejectionStamp}`
        : rejectionStamp;

      // 1. Mise à jour du statut étudiant/élève (strictement scopé school_id)
      const { error: studentError } = await supabase
        .from('students')
        .update({
          status: 'Inactif',
          notes: updatedNotes
        })
        .eq('id', rejectingStudent.id)
        .eq('school_id', user.school_id);

      if (studentError) throw studentError;

      // 2. Rejette UNIQUEMENT les inscriptions en attente (préserve les inscriptions ACTIVE antérieures)
      await supabase
        .from('enrollments')
        .update({ status: 'REJECTED' })
        .eq('student_id', rejectingStudent.id)
        .eq('school_id', user.school_id)
        .in('status', PENDING_ENROLLMENT_STATUSES);

      const displayName = formatStudentName(
        rejectingStudent.last_name,
        rejectingStudent.first_name
      ).fullName;

      AuditLogger.log({
        action: 'UPDATE',
        entity_id: rejectingStudent.id,
        entity_type: 'student',
        details: {
          name: displayName,
          reason: finalReason,
          operation: 'REJECT_STUDENT',
          school_id: user.school_id,
          campus_id: rejectingStudent.campus_id || rejectingStudent.class?.campus_id || null
        },
        school_id: user.school_id,
        user_id: user.id
      });

      toast.success(`Le dossier de ${displayName} a été rejeté.`);
      setRejectingStudent(null);
      setReviewingStudent(null);
      setConfirmIncomplete(false);
      setRejectionReason('');
      setRejectionCustomNote('');
      fetchPendingStudents();
    } catch (error: any) {
      console.error('Erreur lors du rejet:', error);
      toast.error(error?.message || 'Erreur lors du rejet du dossier');
    } finally {
      setActionLoading(false);
    }
  };

  const openReview = (student: any) => {
    setReviewingStudent(student);
    setConfirmIncomplete(false);
    if (student?.submitted_documents) {
      const normalized = normalizeStudentDocuments(
        student.submitted_documents,
        school?.school_type,
        school?.global_settings
      );
      const newChecklist: Record<string, boolean> = { ...initialChecklist };
      Object.keys(normalized).forEach(key => {
        newChecklist[key] = normalized[key]?.status === 'VALIDE';
      });
      setChecklist(newChecklist);
    } else {
      setChecklist(initialChecklist);
    }
  };

  const toggleAllChecklist = () => {
    const nextValue = !checklistStats.allChecked;
    const updated: Record<string, boolean> = {};
    docDefs.forEach(d => {
      updated[d.id] = nextValue;
    });
    setChecklist(updated);
    setConfirmIncomplete(false);
  };

  const getCampusName = (campusId?: string | null) => {
    if (!campuses || campuses.length === 0) return 'Campus Principal';
    if (!campusId) return campuses[0]?.name || 'Campus Principal';
    const campus = campuses.find(c => c.id === campusId);
    return campus ? campus.name : campuses[0]?.name || 'Campus Principal';
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() || urgencyFilter !== 'ALL' || (!isCampusLocked && selectedCampus !== 'ALL')
  );

  const countLabel = (n: number) => `${n} ${n <= 1 ? 'dossier' : 'dossiers'}`;
  const daysLabel = (d: number) =>
    d === 0 ? "Aujourd'hui" : d === 1 ? '1 jour' : `${d} jours`;

  return (
    <div className="space-y-3 sm:space-y-3.5 max-w-7xl mx-auto pb-6 animate-in fade-in duration-300">
      {/* En-tête compact & moderne : Commission d'Admission */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl shadow-md border border-slate-800/80 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-indigo-500/15 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-white leading-tight">
                  Commission d'Admission
                </h1>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/25 text-indigo-200 border border-indigo-400/30">
                  {getSchoolTypeBadge(school?.school_type)}
                </span>
              </div>
              <p className="text-indigo-200/80 text-xs font-medium truncate mt-0.5">
                Contrôle des pièces et validation des dossiers {terminology.students.toLowerCase()} en attente.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchPendingStudents}
              disabled={loading}
              className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 disabled:opacity-60 px-3 py-1.5 rounded-xl border border-white/10 text-xs font-bold text-white transition-all cursor-pointer"
              title="Actualiser la file d'attente"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Actualiser</span>
            </button>

            <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/10">
              <span className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider hidden xs:inline">
                File
              </span>
              <span className="text-sm font-black text-white leading-none whitespace-nowrap">
                {countLabel(filteredStudents.length)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Barre compacte Filtres, KPIs & Campus */}
      <div className="bg-white p-2.5 sm:p-3 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        {/* Filtres rapides */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
          <button
            type="button"
            onClick={() => setUrgencyFilter('ALL')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap cursor-pointer ${
              urgencyFilter === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                kpis.total > 0 ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'
              }`}
            />
            En attente
            <span
              className={`px-1.5 py-0.2 rounded-md text-[10px] font-black ${
                urgencyFilter === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
              }`}
            >
              {kpis.total}
            </span>
          </button>

          {kpis.urgent > 0 && (
            <button
              type="button"
              onClick={() => setUrgencyFilter(prev => (prev === 'URGENT' ? 'ALL' : 'URGENT'))}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all whitespace-nowrap cursor-pointer ${
                urgencyFilter === 'URGENT'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
              }`}
            >
              <AlertTriangle size={12} />
              +3 jours
              <span
                className={`px-1.5 py-0.2 rounded-md text-[10px] font-black ${
                  urgencyFilter === 'URGENT' ? 'bg-white/20 text-white' : 'bg-rose-200/70 text-rose-800'
                }`}
              >
                {kpis.urgent}
              </span>
            </button>
          )}
        </div>

        {/* Sélecteur Campus (uniquement multi-campus ou verrouillé) & Recherche */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
          {(hasMultipleCampuses || isCampusLocked) && campuses && campuses.length > 0 && (
            <div className="relative shrink-0">
              <Building2
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              {isCampusLocked ? (
                <div className="pl-8 pr-3 py-1.5 text-xs font-bold bg-slate-100 border border-slate-200 rounded-xl text-slate-700 flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {getCampusName(user.campus_id)}
                </div>
              ) : (
                <select
                  value={selectedCampus}
                  onChange={e => setSelectedCampus(e.target.value)}
                  className="w-full sm:w-auto pl-8 pr-7 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none cursor-pointer"
                >
                  <option value="ALL">Tous les Campus / Annexes</option>
                  {campuses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="relative flex-1 sm:w-64">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              placeholder={`Nom, réf., tél. ou ${terminology.class.toLowerCase()}...`}
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none placeholder:text-slate-400 transition-all font-medium text-slate-800"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                aria-label="Effacer la recherche"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Contenu Principal : Liste dense Desktop + Cartes Mobile/Tablette */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs py-10 px-4 flex flex-col items-center justify-center text-slate-500 gap-2.5">
          <div className="w-7 h-7 border-[3px] border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
          <p className="text-xs font-semibold">Chargement des dossiers en attente...</p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs py-8 sm:py-10 px-4 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-12 h-12 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-500" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              {hasActiveFilters ? 'Aucun résultat pour ce filtre' : "File d'attente vide"}
            </h3>
            <p className="text-slate-500 text-xs leading-relaxed">
              {hasActiveFilters
                ? 'Essayez de modifier la recherche, le campus ou le filtre de délai.'
                : `Tous les dossiers ${terminology.students.toLowerCase()} sont actuellement validés. Un dossier apparaît ici dès que son statut est placé « En attente ».`}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setUrgencyFilter('ALL');
                  if (!isCampusLocked) setSelectedCampus('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                <X size={13} /> Réinitialiser les filtres
              </button>
            ) : (
              <>
                <Link
                  to="/eleves"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  <Users size={13} /> Registre {terminology.students}
                </Link>
                <Link
                  to="/eleves/ajouter"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-xs"
                >
                  <UserPlus size={13} /> {terminology.enrollment}
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Vue Mobile & Tablette (< md) : Cartes denses */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:hidden">
            {filteredStudents.map(student => {
              const displayName = formatStudentName(student.last_name, student.first_name).fullName;
              const code = student.matricule || student.reference_number;
              const daysWaiting = getDaysWaiting(student.created_at);
              const isUrgent = daysWaiting >= 3;
              const studentCampusId = student.campus_id || student.class?.campus_id;
              const docProg = getStudentDocProgress(student);

              return (
                <div
                  key={student.id}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3 flex flex-col gap-2.5 hover:border-indigo-200 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {student.photo_url ? (
                        <img
                          src={student.photo_url}
                          alt={displayName}
                          className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 border ${
                            student.gender === 'F'
                              ? 'bg-pink-50 text-pink-600 border-pink-200'
                              : 'bg-indigo-50 text-indigo-600 border-indigo-200'
                          }`}
                        >
                          {(student.last_name || '').charAt(0)}
                          {(student.first_name || '').charAt(0)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 text-sm truncate leading-tight">
                          {displayName || 'Sans nom'}
                        </p>
                        <p className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                          {code ? (
                            <span className="font-mono bg-slate-100 px-1.5 py-0.2 rounded text-slate-600 mr-1">
                              {code}
                            </span>
                          ) : null}
                          {student.parent_phone || student.phone || 'Tél. non renseigné'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                        isUrgent
                          ? 'bg-rose-100 text-rose-700 border border-rose-200/70'
                          : 'bg-amber-50 text-amber-700 border border-amber-200/70'
                      }`}
                    >
                      <Clock size={10} />
                      {daysLabel(daysWaiting)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                      {student.class?.name || `${terminology.class} non assignée`}
                    </span>
                    {hasMultipleCampuses && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-slate-100 text-slate-600">
                        <MapPin size={10} />
                        {getCampusName(studentCampusId)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold bg-slate-50 text-slate-600 border border-slate-200/70">
                      <FileCheck2 size={10} />
                      {docProg.validated}/{docProg.total} pièces
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <span className="text-[11px] font-medium text-slate-500">
                      {formatLocalDate(
                        student.created_at,
                        { day: 'numeric', month: 'short', year: 'numeric' },
                        '—'
                      )}
                      {' · '}
                      {getStudentAgeLabel(student)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openReview(student)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                    >
                      Examiner
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Vue Desktop (>= md) : Tableau dense & responsive */}
          <div className="hidden md:block">
            <ResponsiveTableWrapper minWidth="min-w-[680px]" maxHeight="max-h-[65vh]" defaultScrollHeight>
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs border-b border-slate-200">
                  <tr className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500">
                    <th className="py-2.5 px-3.5">Candidat ({terminology.student})</th>
                    <th className="py-2.5 px-3">{terminology.class}</th>
                    <th className="py-2.5 px-3 w-36">Pièces</th>
                    <th className="py-2.5 px-3">Date de dépôt</th>
                    <th className="py-2.5 px-3 text-center">Âge</th>
                    <th className="py-2.5 px-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map(student => {
                    const displayName = formatStudentName(student.last_name, student.first_name).fullName;
                    const code = student.matricule || student.reference_number;
                    const daysWaiting = getDaysWaiting(student.created_at);
                    const isUrgent = daysWaiting >= 3;
                    const studentCampusId = student.campus_id || student.class?.campus_id;
                    const docProg = getStudentDocProgress(student);

                    return (
                      <tr
                        key={student.id}
                        className="hover:bg-indigo-50/30 transition-colors group"
                      >
                        <td className="py-2.5 px-3.5">
                          <div className="flex items-center gap-2.5">
                            {student.photo_url ? (
                              <img
                                src={student.photo_url}
                                alt={displayName}
                                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-[11px] shrink-0 border ${
                                  student.gender === 'F'
                                    ? 'bg-pink-50 text-pink-600 border-pink-200'
                                    : 'bg-indigo-50 text-indigo-600 border-indigo-200'
                                }`}
                              >
                                {(student.last_name || '').charAt(0)}
                                {(student.first_name || '').charAt(0)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 text-[13px] leading-tight truncate">
                                {displayName || 'Sans nom'}
                              </p>
                              <p className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5 mt-0.5 truncate">
                                {code ? (
                                  <span className="font-mono bg-slate-100 px-1 py-0.2 rounded text-slate-600 text-[10px]">
                                    {code}
                                  </span>
                                ) : (
                                  <span>Nouveau dossier</span>
                                )}
                                {(student.parent_phone || student.phone) && (
                                  <span className="text-slate-400">
                                    • {student.parent_phone || student.phone}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex flex-col gap-0.5 items-start">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                              {student.class?.name || `${terminology.class} non assignée`}
                            </span>
                            {hasMultipleCampuses && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                                <MapPin size={10} className="text-slate-400" />
                                {getCampusName(studentCampusId)}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold">
                              <span
                                className={
                                  docProg.validated === docProg.total && docProg.total > 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                                }
                              >
                                {docProg.validated}/{docProg.total}
                              </span>
                              <span className="text-[10px] text-slate-400">{docProg.pct}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  docProg.pct === 100
                                    ? 'bg-emerald-500'
                                    : docProg.pct >= 50
                                    ? 'bg-indigo-500'
                                    : 'bg-amber-400'
                                }`}
                                style={{ width: `${docProg.pct}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-700 whitespace-nowrap">
                              {formatLocalDate(
                                student.created_at,
                                { day: 'numeric', month: 'short', year: 'numeric' },
                                '—'
                              )}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md whitespace-nowrap ${
                                isUrgent
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              <Clock size={9} />
                              {daysLabel(daysWaiting)}
                            </span>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-center">
                          <span className="text-xs font-bold text-slate-700 whitespace-nowrap">
                            {getStudentAgeLabel(student)}
                          </span>
                        </td>

                        <td className="py-2.5 px-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => openReview(student)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-indigo-600 text-indigo-600 hover:text-white text-xs font-bold rounded-lg border border-slate-200 hover:border-indigo-600 shadow-2xs transition-all cursor-pointer"
                          >
                            Examiner
                            <ChevronRight size={13} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ResponsiveTableWrapper>
          </div>
        </>
      )}

      {/* Modale d'Examen Rapide (compacte, fluide, sans window.confirm) */}
      {reviewingStudent && (() => {
        const reviewName = formatStudentName(
          reviewingStudent.last_name,
          reviewingStudent.first_name
        ).fullName;
        const reviewDob = reviewingStudent.dob || reviewingStudent.date_of_birth;
        const reviewPob = reviewingStudent.pob || reviewingStudent.place_of_birth;
        const reviewCode = reviewingStudent.matricule || reviewingStudent.reference_number;
        const reviewCampusId = reviewingStudent.campus_id || reviewingStudent.class?.campus_id;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150">
            <div
              className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs"
              onClick={() => {
                if (!actionLoading) {
                  setConfirmIncomplete(false);
                  setReviewingStudent(null);
                }
              }}
            />

            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92dvh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-150">
              {/* Header compact */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 bg-slate-50/80 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  {reviewingStudent.photo_url ? (
                    <img
                      src={reviewingStudent.photo_url}
                      alt={reviewName}
                      className="w-10 h-10 rounded-xl object-cover border border-indigo-200 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-sm border border-indigo-200 shrink-0">
                      {(reviewingStudent.last_name || '').charAt(0)}
                      {(reviewingStudent.first_name || '').charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-black text-slate-900 truncate leading-tight">
                      {reviewName}
                    </h2>
                    <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className="text-[10px] font-mono font-bold text-slate-500 bg-white px-1.5 py-0.2 rounded border border-slate-200">
                        {reviewCode || `#${String(reviewingStudent.id).slice(0, 8)}`}
                      </span>
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                        En attente
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                          checklistStats.allChecked
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            : 'text-indigo-700 bg-indigo-50 border-indigo-200'
                        }`}
                      >
                        {checklistStats.checked}/{checklistStats.total} pièces validées
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmIncomplete(false);
                    setReviewingStudent(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer shrink-0"
                  aria-label="Fermer"
                >
                  <XCircle size={20} />
                </button>
              </div>

              {/* Body compact 2 colonnes */}
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 sm:gap-4">
                  {/* Colonne Gauche : Fiche synthétique */}
                  <div className="md:col-span-5 space-y-3">
                    <div className="bg-slate-50/90 rounded-xl p-3 border border-slate-200/80 space-y-2">
                      <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <User size={12} /> Profil {formatOfTerm(terminology.student)}
                      </h3>
                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-1.5">
                          <dt className="text-slate-500">Naissance</dt>
                          <dd className="font-bold text-slate-900 text-right">
                            {reviewDob
                              ? formatLocalDate(reviewDob, { day: '2-digit', month: '2-digit', year: 'numeric' })
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-1.5">
                          <dt className="text-slate-500">Sexe</dt>
                          <dd className="font-bold text-slate-900">
                            {reviewingStudent.gender === 'M'
                              ? 'Masculin'
                              : reviewingStudent.gender === 'F'
                              ? 'Féminin'
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-1.5">
                          <dt className="text-slate-500">Lieu</dt>
                          <dd className="font-bold text-slate-900 text-right truncate max-w-[60%]">
                            {reviewPob || '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500">Établ. préc.</dt>
                          <dd className="font-bold text-slate-900 text-right truncate max-w-[60%]">
                            {reviewingStudent.previous_school || '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="bg-indigo-50/60 rounded-xl p-3 border border-indigo-100 space-y-2">
                      <h3 className="text-[10px] font-black uppercase tracking-wider text-indigo-600/80 flex items-center gap-1.5">
                        <Building2 size={12} /> Affectation
                      </h3>
                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-600">{terminology.class}</dt>
                          <dd className="font-black text-indigo-700 bg-indigo-100/90 px-2 py-0.5 rounded-md">
                            {reviewingStudent.class?.name || 'Non spécifiée'}
                          </dd>
                        </div>
                        {(hasMultipleCampuses || Boolean(reviewCampusId)) && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-indigo-100">
                            <dt className="text-slate-600">Campus</dt>
                            <dd className="font-bold text-slate-800 flex items-center gap-1">
                              <MapPin size={11} className="text-indigo-500" />
                              {getCampusName(reviewCampusId)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    <div className="bg-slate-50/90 rounded-xl p-3 border border-slate-200/80 space-y-2">
                      <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Phone size={12} /> Contacts & Responsables
                      </h3>
                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-1.5">
                          <dt className="text-slate-500">Responsable</dt>
                          <dd className="font-bold text-slate-900 text-right truncate max-w-[60%]">
                            {reviewingStudent.parent_name || '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 pb-1.5">
                          <dt className="text-slate-500">Téléphone</dt>
                          <dd className="font-bold text-slate-900">
                            {reviewingStudent.parent_phone || reviewingStudent.phone || '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500">Email</dt>
                          <dd className="font-bold text-slate-900 truncate max-w-[65%]">
                            {reviewingStudent.parent_email || reviewingStudent.email || '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>

                  {/* Colonne Droite : Checklist des pièces */}
                  <div className="md:col-span-7 flex flex-col">
                    <div className="bg-white rounded-xl p-3 border border-slate-200 flex-1 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <FileCheck2 size={14} className="text-indigo-600 shrink-0" />
                          <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-700 truncate">
                            Contrôle des Pièces
                          </h3>
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0">
                            {getSchoolTypeBadge(school?.school_type)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={toggleAllChecklist}
                          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded-lg transition-colors inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {checklistStats.allChecked ? (
                            <>
                              <Square size={12} /> Tout décocher
                            </>
                          ) : (
                            <>
                              <CheckSquare size={12} /> Tout cocher
                            </>
                          )}
                        </button>
                      </div>

                      {/* Barre de progression des pièces */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          <span className="text-slate-600">
                            {checklistStats.checked} / {checklistStats.total} vérifiées
                            {checklistStats.mandatoryTotal > 0 && (
                              <span className="text-slate-400">
                                {' '}
                                ({checklistStats.mandatoryChecked}/{checklistStats.mandatoryTotal} oblig.)
                              </span>
                            )}
                          </span>
                          <span
                            className={`font-black ${
                              checklistStats.pct === 100 ? 'text-emerald-600' : 'text-indigo-600'
                            }`}
                          >
                            {checklistStats.pct}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              checklistStats.pct === 100 ? 'bg-emerald-500' : 'bg-indigo-600'
                            }`}
                            style={{ width: `${checklistStats.pct}%` }}
                          />
                        </div>
                      </div>

                      {/* Liste compacte scrollable */}
                      <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-0.5 custom-scrollbar">
                        {docDefs.map(def => {
                          const rawDoc = reviewingStudent?.submitted_documents?.[def.id];
                          const fileUrl = rawDoc?.file_url || rawDoc?.url || null;
                          const isChecked = !!checklist[def.id];

                          return (
                            <label
                              key={def.id}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                                isChecked
                                  ? 'bg-emerald-50/40 border-emerald-200/80'
                                  : 'bg-white border-slate-200/80 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={e => {
                                  setChecklist(p => ({ ...p, [def.id]: e.target.checked }));
                                  setConfirmIncomplete(false);
                                }}
                                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/20 cursor-pointer shrink-0"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-900">{def.name}</span>
                                  {def.required ? (
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                                      Obligatoire
                                    </span>
                                  ) : (
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-500">
                                      Facultatif
                                    </span>
                                  )}
                                  {isChecked && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-100/80 text-emerald-700 inline-flex items-center gap-0.5">
                                      <Check size={9} /> Validé
                                    </span>
                                  )}
                                </div>
                                {def.description && (
                                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                    {def.description}
                                  </p>
                                )}
                                {fileUrl && (
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 mt-1 bg-indigo-50 px-2 py-0.5 rounded-md"
                                  >
                                    <FileText size={11} />
                                    Voir la pièce
                                    <ExternalLink size={10} />
                                  </a>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer compact avec confirmation inline (sans window.confirm) */}
              <div className="px-4 py-3 border-t border-slate-200/80 bg-slate-50 shrink-0 space-y-2.5">
                {confirmIncomplete && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                      <span>
                        {checklistStats.unchecked}{' '}
                        {checklistStats.unchecked <= 1 ? 'pièce non cochée' : 'pièces non cochées'}.
                        Valider et activer tout de même ?
                      </span>
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmIncomplete(false)}
                        disabled={actionLoading}
                        className="px-2.5 py-1 text-xs font-bold bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 rounded-lg cursor-pointer"
                      >
                        Retour
                      </button>
                      <button
                        type="button"
                        onClick={() => handleValidate(reviewingStudent, true)}
                        disabled={actionLoading}
                        className="px-3 py-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-lg cursor-pointer"
                      >
                        {actionLoading ? 'Validation...' : 'Confirmer quand même'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmIncomplete(false);
                      setRejectionReason('');
                      setRejectionCustomNote('');
                      setRejectingStudent(reviewingStudent);
                    }}
                    disabled={actionLoading}
                    className="px-4 py-2 bg-white hover:bg-rose-50 text-rose-600 text-xs font-bold rounded-xl border border-rose-200 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserX size={15} />
                    Rejeter le dossier
                  </button>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    {!checklistStats.allChecked && !confirmIncomplete && (
                      <span className="text-[11px] font-semibold text-amber-700 inline-flex items-center justify-center gap-1">
                        <AlertCircle size={12} /> {checklistStats.unchecked}{' '}
                        {checklistStats.unchecked <= 1 ? 'pièce restante' : 'pièces restantes'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleValidate(reviewingStudent)}
                      disabled={actionLoading}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold rounded-xl shadow-sm transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <UserCheck size={15} />
                      {actionLoading ? 'Validation...' : 'Valider & Activer'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modale de Rejet compacte avec note optionnelle / obligatoire si "Autre" */}
      {rejectingStudent && (() => {
        const rejectName = formatStudentName(
          rejectingStudent.last_name,
          rejectingStudent.first_name
        ).fullName;
        const isOther = rejectionReason === 'Autre (Préciser en note)';
        const canSubmit = Boolean(rejectionReason) && (!isOther || rejectionCustomNote.trim().length > 0);

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
            <div
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs"
              onClick={() => {
                if (!actionLoading) setRejectingStudent(null);
              }}
            />
            <div className="relative bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3 mb-3.5">
                <div className="w-10 h-10 bg-rose-100 text-rose-600 rounded-xl flex items-center justify-center shrink-0">
                  <UserX size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 leading-tight">
                    Rejeter le dossier
                  </h3>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {rejectName} — consigné dans le journal d'audit.
                  </p>
                </div>
              </div>

              <form onSubmit={handleReject} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Motif du rejet <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={rejectionReason}
                    onChange={e => setRejectionReason(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 outline-none"
                  >
                    <option value="">Sélectionner un motif...</option>
                    <option value="Dossier incomplet (pièces manquantes)">
                      Dossier incomplet (pièces manquantes)
                    </option>
                    <option value="Capacité d'accueil atteinte (Classe complète)">
                      Capacité d'accueil atteinte ({terminology.class} complète)
                    </option>
                    <option value="Âge ou niveau non conforme">Âge ou niveau non conforme</option>
                    <option value="Défaut de paiement des frais de dossier">
                      Défaut de paiement des frais de dossier
                    </option>
                    <option value="Autre (Préciser en note)">Autre (préciser ci-dessous)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {isOther ? (
                      <>
                        Précision du motif <span className="text-rose-500">*</span>
                      </>
                    ) : (
                      'Note complémentaire (optionnelle)'
                    )}
                  </label>
                  <textarea
                    rows={2}
                    required={isOther}
                    value={rejectionCustomNote}
                    onChange={e => setRejectionCustomNote(e.target.value)}
                    placeholder={
                      isOther
                        ? 'Expliquez la raison du rejet...'
                        : 'Détail utile pour le suivi administratif...'
                    }
                    className="w-full px-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 outline-none resize-none"
                  />
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setRejectingStudent(null)}
                    disabled={actionLoading}
                    className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading || !canSubmit}
                    className="flex-1 px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition-colors shadow-sm cursor-pointer"
                  >
                    {actionLoading ? 'Rejet...' : 'Confirmer le rejet'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default ValidationList;
