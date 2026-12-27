import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Users, Search, Plus, MoreVertical, Briefcase, RefreshCcw, BookOpen, WifiOff, BadgeCheck, Edit2, Trash2, ChevronRight, UserCog, AlertTriangle, X, ShieldAlert,
  Loader2, Clock, Settings, FileText, TrendingUp, History, LayoutGrid, List, Phone, Mail, Banknote, Coins, UserCheck, Shield, Sparkles, Eye
} from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { supabase, isValidUuid, isBrowserStrictlyOffline } from '../supabase';
import { StaffMember, UserProfile, UserRole } from '../types';
import Modal from './Modal';
import { AuditLogger } from '../utils/auditLogger';
import { formatStudentName } from '../utils/formatters';
import StaffRolesManager from './StaffRolesManager';
import SettlementSlip from './SettlementSlip';
import SalaryUpdateModal from './SalaryUpdateModal';
import SalaryHistoryModal from './SalaryHistoryModal';
import StaffDetailModal from './StaffDetailModal';
import { StaffReconductionModal } from './StaffReconductionModal';
import { useSchool } from '../contexts/SchoolContext';
import { getAcademicYearScope, invalidateSchoolAcademicCaches } from '../utils/academicYearScope';
import {
  fetchStaffYearRenewalState,
  evaluateStaffForAcademicYear,
  getContractDisplayInfo,
  isContractPermanent,
} from '../utils/staffReconduction';
import { ModernRegistrySkeleton, SkeletonCard, SkeletonTable, FluidLoadingState } from './SkeletonLoader';
import { ResponsiveTableWrapper } from './ResponsiveTableWrapper';

const StaffManagement: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { currentCampusId, campuses, school, activeAcademicYear, selectedAcademicYear, terminology } = useSchool();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOfflineMode, setIsOfflineMode] = useState(isBrowserStrictlyOffline());
  
  const [deleteCandidate, setDeleteCandidate] = useState<StaffMember | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [fireCandidate, setFireCandidate] = useState<StaffMember | null>(null);
  const [isFiring, setIsFiring] = useState(false);
  const [fireReason, setFireReason] = useState('');
  const [noticeAmount, setNoticeAmount] = useState<string>('');
  const [isRolesManagerOpen, setIsRolesManagerOpen] = useState(false);
  const [selectedSettlement, setSelectedSettlement] = useState<StaffMember | null>(null);
  const [schoolName, setSchoolName] = useState('EduNova Pro');

  const [salaryUpdateTarget, setSalaryUpdateTarget] = useState<StaffMember | null>(null);
  const [salaryHistoryTarget, setSalaryHistoryTarget] = useState<StaffMember | null>(null);
  const [viewingStaff, setViewingStaff] = useState<StaffMember | null>(null);

  const [isRehiring, setIsRehiring] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('table');
  const [contractFilter, setContractFilter] = useState<'all' | 'Permanent' | 'NonPermanent' | 'AwaitingReconduction'>('all');
  const [isReconductionModalOpen, setIsReconductionModalOpen] = useState(false);
  const [targetYearLabel, setTargetYearLabel] = useState<string>('');
  const [academicYearsCount, setAcademicYearsCount] = useState<number>(0);

  const fetchStaff = useCallback(async () => {
    if (!user?.school_id) return;
    setLoading(true);
    try {
      let staffQuery = supabase
          .from('staff')
          .select('*')
          .eq('school_id', user.school_id)
          .order('last_name', { ascending: true });

      if (currentCampusId && isValidUuid(currentCampusId)) {
        staffQuery = staffQuery.eq('campus_id', currentCampusId);
      }

      const [staffRes, schoolRes, yearsRes, assignRes] = await Promise.all([
        staffQuery,
        supabase
          .from('schools')
          .select('name, global_settings')
          .eq('id', user.school_id)
          .single(),
        supabase
          .from('academic_years')
          .select('*')
          .eq('school_id', user.school_id),
        supabase
          .from('staff_assignments')
          .select('id, staff_id, duration_hours, hourly_rate, academic_year_id')
          .eq('school_id', user.school_id),
      ]);

      if (staffRes.error) throw staffRes.error;
      if (schoolRes.data) setSchoolName(schoolRes.data.name);

      const allYears = yearsRes.data || [];
      setAcademicYearsCount(allYears.length);

      const targetYear =
        (selectedAcademicYear && allYears.find((y: any) => y.id === selectedAcademicYear.id)) ||
        (activeAcademicYear && allYears.find((y: any) => y.id === activeAcademicYear.id)) ||
        allYears.find((y: any) => y.is_active || y.status === 'ACTIVE') ||
        allYears[0] ||
        null;

      setTargetYearLabel(targetYear?.label || '');

      if (staffRes.data) {
        const yearScope = targetYear ? getAcademicYearScope(allYears, targetYear) : null;
        const [renewalState, slipsRes] = targetYear
          ? await Promise.all([
              fetchStaffYearRenewalState(
                user.school_id,
                targetYear.id,
                schoolRes.data?.global_settings || (school as any)?.global_settings
              ),
              supabase
                .from('payroll_slips')
                .select('staff_id')
                .eq('school_id', user.school_id)
                .eq('academic_year_id', targetYear.id),
            ])
          : [{ renewedStaffIds: new Set<string>(), nonRenewedStaffIds: new Set<string>() }, { data: [] }];

        const allAssignments = assignRes.data || [];
        const targetAssignments = targetYear && yearScope
          ? allAssignments.filter(
              (a: any) => a.academic_year_id === targetYear.id || (yearScope.allowUntaggedLegacy && !a.academic_year_id)
            )
          : allAssignments;

        const otherYearAssignedStaffIds = new Set<string>(
          targetYear
            ? allAssignments
                .filter((a: any) => a.academic_year_id && a.academic_year_id !== targetYear.id)
                .map((a: any) => a.staff_id)
                .filter(Boolean)
            : []
        );

        const staffIdsWithTargetSlips = new Set<string>(
          (slipsRes?.data || []).map((sl: any) => sl.staff_id).filter(Boolean)
        );

        const staffWithHours = staffRes.data.map(s => {
          const memberTargetAssignments = targetAssignments.filter((h: any) => h.staff_id === s.id);
          if (targetYear && yearScope) {
            const evaluated = evaluateStaffForAcademicYear({
              member: s,
              memberTargetAssignments,
              hadOtherYearCourses: otherYearAssignedStaffIds.has(s.id),
              targetYear,
              yearScope,
              renewalState,
              staffIdsWithTargetSlips,
              schoolId: user.school_id,
            });
            return {
              ...s,
              weekly_hours: evaluated.weeklyHours,
              calculated_base_salary: evaluated.totalSalary,
              _awaitingReconduction: evaluated.awaitingReconduction,
              _reconductionReason: evaluated.reason,
              _eligibleForPayroll: evaluated.eligibleForPayroll,
            };
          }

          const hours = memberTargetAssignments.reduce((acc: number, curr: any) => acc + Number(curr.duration_hours || 0), 0);
          const fixedSalary = s.pay_type === 'Fixe' ? Number(s.amount || 0) : 0;
          const teachingSalary = memberTargetAssignments.reduce((acc: number, curr: any) => {
            const rate = Number(curr.hourly_rate) || (s.pay_type === 'Horaire' ? Number(s.amount || 0) : 0);
            return acc + (Number(curr.duration_hours || 0) * rate * 4);
          }, 0);
          return { ...s, weekly_hours: hours, calculated_base_salary: fixedSalary + teachingSalary };
        });

        setStaff(staffWithHours);
        localStorage.setItem('edunova_staff_cache', JSON.stringify(staffWithHours));
        setIsOfflineMode(false);
      }
    } catch (error) {
      console.error(error);
      const cached = localStorage.getItem('edunova_staff_cache');
      if (cached) setStaff(JSON.parse(cached));
      setIsOfflineMode(true);
    } finally {
      setLoading(false);
    }
  }, [user.school_id, currentCampusId, selectedAcademicYear?.id, activeAcademicYear?.id]);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  useEffect(() => {
    const handleYearUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.schoolId && user.school_id && detail.schoolId !== user.school_id) return;
      fetchStaff();
    };
    window.addEventListener('edunova_academic_year_updated', handleYearUpdate);
    return () => window.removeEventListener('edunova_academic_year_updated', handleYearUpdate);
  }, [fetchStaff, user.school_id]);

  const confirmDelete = async () => {
    if (!deleteCandidate) return;
    if (currentCampusId && deleteCandidate.campus_id && deleteCandidate.campus_id !== currentCampusId) {
      toast.error("Action interdite : Cet employé appartient à un autre campus.");
      return;
    }
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('staff').delete().eq('id', deleteCandidate.id).eq('school_id', user.school_id);
      if (error) throw error;

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'DELETE',
        entity_type: 'staff',
        entity_id: deleteCandidate.id,
        details: { name: formatStudentName(deleteCandidate.last_name, deleteCandidate.first_name).fullName, role: deleteCandidate.role }
      });

      setStaff(prev => prev.filter(s => s.id !== deleteCandidate.id));
      setDeleteCandidate(null);
      toast.success("Membre du personnel supprimé avec succès.");
    } catch (err) {
      toast.error("Erreur lors de la suppression Cloud.");
    } finally {
      setIsDeleting(false);
    }
  };

  const confirmFire = async () => {
    if (!fireCandidate) return;
    if (!fireReason.trim()) {
      toast.error("Veuillez indiquer un motif de licenciement.");
      return;
    }
    if (currentCampusId && fireCandidate.campus_id && fireCandidate.campus_id !== currentCampusId) {
      toast.error("Action interdite : Cet employé appartient à un autre campus.");
      return;
    }
    setIsFiring(true);
    try {
      // 1. Update staff status and details
      const termDetails = {
        reason: fireReason,
        notice_amount: noticeAmount ? parseFloat(noticeAmount) : 0,
        date: new Date().toISOString(),
        fired_by: user.id
      };

      const { error: staffError } = await supabase
        .from('staff')
        .update({ 
          status: 'Licencié',
          termination_details: termDetails
        })
        .eq('id', fireCandidate.id)
        .eq('school_id', user.school_id);
        
      if (staffError) throw staffError;

      // 2. Delete their current assignments to free up the schedule
      const { error: assignmentsError } = await supabase
        .from('staff_assignments')
        .delete()
        .eq('staff_id', fireCandidate.id)
        .eq('school_id', user.school_id);
        
      if (assignmentsError) {
        console.warn("Failed to delete staff assignments", assignmentsError);
      }

      // 3. Find associated user profile by email
      if (fireCandidate.email) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id')
          .eq('email', fireCandidate.email)
          .eq('school_id', user.school_id);

        if (profiles && profiles.length > 0) {
          // 4. Disable user access
          for (const profile of profiles) {
             // 4. Disable user access natively
             const { error: toggleError } = await supabase.from('profiles').update({ is_active: false }).eq('id', profile.id);
             
             if (toggleError) {
               console.error("Failed to toggle user status via network:", toggleError);
             }
          }
        }
      }

      // 5. Log the action
      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'FIRE_STAFF',
        entity_type: 'staff',
        entity_id: fireCandidate.id,
        details: { 
          name: formatStudentName(fireCandidate.last_name, fireCandidate.first_name).fullName, 
          role: fireCandidate.role,
          reason: fireReason,
          notice_amount: termDetails.notice_amount
        }
      });

      setStaff(prev => prev.map(s => s.id === fireCandidate.id ? { ...s, status: 'Licencié', termination_details: termDetails } : s));
      invalidateSchoolAcademicCaches(user.school_id);
      window.dispatchEvent(new CustomEvent('edunova_academic_year_updated', { detail: { schoolId: user.school_id } }));
      setFireCandidate(null);
      setFireReason('');
      setNoticeAmount('');
      toast.success("Employé licencié avec succès. Ses accès ont été révoqués. Vous pouvez le retrouver en cochant 'Afficher inactifs'.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Erreur lors du licenciement.");
    } finally {
      setIsFiring(false);
    }
  };

  const confirmRehire = async (staffMember: StaffMember) => {
    if (currentCampusId && staffMember.campus_id && staffMember.campus_id !== currentCampusId) {
      toast.error("Action interdite : Cet employé appartient à un autre campus.");
      return;
    }
    setIsRehiring(true);
    try {
      const { error: staffError } = await supabase
        .from('staff')
        .update({ 
          status: 'Actif',
          termination_details: null
        })
        .eq('id', staffMember.id)
        .eq('school_id', user.school_id);
        
      if (staffError) throw staffError;

      // Reactivate user profile
      if (staffMember.email) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id')
          .eq('email', staffMember.email)
          .eq('school_id', user.school_id);

        if (profiles && profiles.length > 0) {
          for (const profile of profiles) {
             await supabase.from('profiles').update({ is_active: true }).eq('id', profile.id);
          }
        }
      }

      AuditLogger.log({
        school_id: user.school_id,
        user_id: user.id,
        action: 'UPDATE',
        entity_type: 'staff',
        entity_id: staffMember.id,
        details: { 
          name: formatStudentName(staffMember.last_name, staffMember.first_name).fullName, 
          event: 'REHIRE'
        }
      });

      setStaff(prev => prev.map(s => s.id === staffMember.id ? { ...s, status: 'Actif', termination_details: undefined } : s));
      invalidateSchoolAcademicCaches(user.school_id);
      window.dispatchEvent(new CustomEvent('edunova_academic_year_updated', { detail: { schoolId: user.school_id } }));
      toast.success(staffMember.status === 'Inactif' ? "Collaborateur réactivé avec succès." : "Collaborateur ré-embauché avec succès.");
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Erreur lors de la réactivation.");
    } finally {
      setIsRehiring(false);
    }
  };

  const statsKPI = useMemo(() => {
    const activeStaff = staff.filter(s => s.status === 'Actif' || s.status === 'Congé');
    const males = activeStaff.filter(s => s.gender === 'M').length;
    const females = activeStaff.filter(s => s.gender === 'F').length;
    const permanentCount = activeStaff.filter(s => isContractPermanent(s)).length;
    const nonPermanentCount = activeStaff.filter(s => !isContractPermanent(s)).length;
    const awaitingReconductionCount = activeStaff.filter(s => (s as any)._awaitingReconduction).length;

    const totalPayroll = activeStaff.reduce((acc, s) => {
      const salary = s.calculated_base_salary ?? (
        s.pay_type === 'Horaire'
          ? ((s.weekly_hours || 0) * (s.amount || 0) * 4)
          : (s.amount || 0)
      );
      return acc + salary;
    }, 0);

    return { total: activeStaff.length, males, females, permanentCount, nonPermanentCount, awaitingReconductionCount, totalPayroll };
  }, [staff]);

  const filteredStaff = useMemo(() => {
    return staff.filter(s => {
      const matchesSearch = formatStudentName(s.last_name, s.first_name).fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.role.toLowerCase().includes(searchTerm.toLowerCase());
      
      const isActive = s.status === 'Actif' || s.status === 'Congé';
      const matchesActive = showInactive ? true : isActive;
      const matchesContract =
        contractFilter === 'all'
          ? true
          : contractFilter === 'Permanent'
          ? isContractPermanent(s)
          : contractFilter === 'NonPermanent'
          ? !isContractPermanent(s)
          : Boolean((s as any)._awaitingReconduction);

      return matchesSearch && matchesActive && matchesContract;
    });
  }, [staff, searchTerm, showInactive, contractFilter]);

  const schoolTypeLabel =
    school?.school_type === 'UNIVERSITY'
      ? 'Université'
      : school?.school_type === 'PROFESSIONAL'
      ? 'Institut Pro'
      : 'Scolaire';
  const hasMultipleCampuses = Boolean(campuses && campuses.length > 1);
  const activeCampusName = currentCampusId
    ? campuses?.find(c => c.id === currentCampusId)?.name
    : null;
  const memberLabel = `${statsKPI.total} ${statsKPI.total <= 1 ? 'Membre Actif' : 'Membres Actifs'}`;
  const isAdmin =
    user.role === UserRole.SUPER_ADMIN ||
    user.role === UserRole.SCHOOL_ADMIN ||
    user.role === UserRole.DIRECTOR;

  return (
    <div className="max-w-7xl mx-auto space-y-3 sm:space-y-3.5 animate-in fade-in duration-300 pb-8 font-sans">
      {/* En-tête compact & moderne */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl shadow-md border border-slate-800/80 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-56 h-56 bg-indigo-500/15 rounded-full blur-2xl pointer-events-none" />

        <div className="z-10 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
            <Briefcase size={19} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-black text-white tracking-tight leading-tight">
                Registre des Collaborateurs
              </h2>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/25 text-indigo-200 border border-indigo-400/30">
                {schoolTypeLabel}
              </span>
              {hasMultipleCampuses && activeCampusName && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/10 text-slate-200 border border-white/15">
                  {activeCampusName}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 font-medium truncate mt-0.5">
              {schoolName} • {memberLabel}
              {targetYearLabel ? ` • Session ${targetYearLabel}` : ''}
              {terminology?.teacher ? ` • ${terminology.teacher}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 z-10 w-full lg:w-auto shrink-0">
          <button
            type="button"
            onClick={fetchStaff}
            className="p-2 bg-white/10 hover:bg-white/20 text-slate-200 rounded-xl border border-white/10 transition-all active:scale-95 flex items-center justify-center cursor-pointer"
            title="Actualiser"
          >
            <RefreshCcw size={15} className={loading ? 'animate-spin' : ''} />
          </button>

          {isAdmin && (
            <>
              {academicYearsCount > 1 && (
                <button
                  type="button"
                  onClick={() => setIsReconductionModalOpen(true)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 px-3 rounded-xl shadow-xs transition-all flex items-center gap-1.5 text-xs whitespace-nowrap active:scale-95 cursor-pointer"
                >
                  <RefreshCcw size={13} />
                  <span>Reconduire</span>
                  {statsKPI.awaitingReconductionCount > 0 && (
                    <span className="px-1.5 py-0.2 bg-white/25 text-white rounded-full text-[10px] font-black">
                      {statsKPI.awaitingReconductionCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsRolesManagerOpen(true)}
                className="bg-slate-800/90 text-indigo-200 font-bold py-2 px-3 rounded-xl border border-indigo-400/30 hover:bg-indigo-950 transition-all flex items-center gap-1.5 text-xs whitespace-nowrap cursor-pointer"
              >
                <Settings size={14} /> <span>Postes</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/personnel/embaucher')}
                className="bg-gradient-to-r from-indigo-600 to-blue-600 text-white font-bold py-2 px-3.5 rounded-xl shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-blue-500 transition-all flex items-center gap-1.5 text-xs whitespace-nowrap active:scale-95 cursor-pointer"
              >
                <Plus size={15} /> <span>Nouvelle Embauche</span>
              </button>
            </>
          )}
        </div>
      </div>

      <StaffRolesManager
        user={user}
        isOpen={isRolesManagerOpen}
        onClose={() => setIsRolesManagerOpen(false)}
      />

      {/* KPIs Compacts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Users size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Effectif RH</p>
            <p className="text-lg sm:text-xl font-black text-slate-900 leading-tight">{statsKPI.total}</p>
            <p className="text-[10px] text-slate-500 font-medium truncate">{statsKPI.males} H • {statsKPI.females} F</p>
          </div>
        </div>

        <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <UserCheck size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Permanents</p>
            <p className="text-lg sm:text-xl font-black text-slate-900 leading-tight">{statsKPI.permanentCount}</p>
            <p className="text-[10px] text-emerald-600 font-bold truncate">Titulaires / CDI</p>
          </div>
        </div>

        <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Non-Permanents</p>
            <p className="text-lg sm:text-xl font-black text-slate-900 leading-tight">{statsKPI.nonPermanentCount}</p>
            <p className="text-[10px] text-amber-600 font-bold truncate">Vacataires & CDD</p>
          </div>
        </div>

        <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Coins size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Masse Salariale</p>
            <p className="text-sm sm:text-base font-mono font-black text-slate-900 leading-tight whitespace-nowrap">
              {statsKPI.totalPayroll.toLocaleString()} <span className="text-[10px] text-slate-400 font-sans">HTG</span>
            </p>
            <p className={`text-[10px] font-bold truncate ${statsKPI.awaitingReconductionCount > 0 ? 'text-amber-600' : 'text-blue-600'}`}>
              {statsKPI.awaitingReconductionCount > 0
                ? `${statsKPI.awaitingReconductionCount} à reconduire`
                : `Session ${targetYearLabel || 'active'}`}
            </p>
          </div>
        </div>
      </div>

      {/* Barre Recherche & Filtres compacte */}
      <div className="bg-white p-2.5 sm:p-3 rounded-2xl shadow-2xs border border-slate-200/90 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center flex-1 w-full bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500 transition-all">
          <Search className="text-slate-400 mr-2 shrink-0" size={15} />
          <input
            type="text"
            placeholder="Nom, prénom, rôle ou téléphone..."
            className="flex-1 bg-transparent text-slate-900 font-medium text-xs outline-none placeholder:text-slate-400"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button type="button" onClick={() => setSearchTerm('')} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-between lg:justify-end">
          <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setContractFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap cursor-pointer ${contractFilter === 'all' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Tous
            </button>
            <button
              type="button"
              onClick={() => setContractFilter('Permanent')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap cursor-pointer ${contractFilter === 'Permanent' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Permanents
            </button>
            <button
              type="button"
              onClick={() => setContractFilter('NonPermanent')}
              className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap cursor-pointer ${contractFilter === 'NonPermanent' ? 'bg-white text-amber-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Non-Permanents
            </button>
            {statsKPI.awaitingReconductionCount > 0 && (
              <button
                type="button"
                onClick={() => setContractFilter('AwaitingReconduction')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap cursor-pointer ${contractFilter === 'AwaitingReconduction' ? 'bg-white text-amber-800 shadow-2xs' : 'text-amber-700 hover:text-amber-900'}`}
              >
                À reconduire ({statsKPI.awaitingReconductionCount})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="flex items-center gap-1.5 cursor-pointer bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 transition-colors">
              <input
                type="checkbox"
                className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />
              <span className="text-xs text-slate-600 font-bold">Inactifs</span>
            </label>

            <div className="hidden md:flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === 'grid' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400 hover:text-slate-700'}`}
                title="Vue Cartes"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${viewMode === 'table' ? 'bg-white text-indigo-600 shadow-2xs' : 'text-slate-400 hover:text-slate-700'}`}
                title="Vue Tableau"
              >
                <List size={15} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Staff Registry Container */}
      {loading && staff.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 border border-slate-200/80 shadow-sm space-y-6">
          <FluidLoadingState 
            message="Chargement du Registre RH & Collaborateurs..." 
            subtext="Récupération sécurisée des dossiers du personnel, contrats et paies..." 
          />
          {viewMode === 'grid' ? (
            <SkeletonCard count={6} />
          ) : (
            <SkeletonTable rows={6} />
          )}
        </div>
      ) : filteredStaff.length === 0 ? (
        <div className="bg-white rounded-2xl py-10 px-4 shadow-2xs border border-slate-200 flex flex-col items-center justify-center text-center gap-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-500 flex items-center justify-center">
            <Users size={24} />
          </div>
          <p className="text-slate-800 font-black text-sm">Aucun collaborateur trouvé</p>
          <p className="text-xs text-slate-500 max-w-sm">
            Aucun dossier ne correspond à vos critères de recherche.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW OF CARDS */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5">
          <AnimatePresence>
            {filteredStaff.map((s) => {
              const fullName = formatStudentName(s.last_name, s.first_name).fullName;
              const isInactive = s.status === 'Inactif' || s.status === 'Licencié';

              return (
                <motion.div
                  key={s.id}
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.15 }}
                  className={`bg-white rounded-2xl p-3.5 sm:p-4 border shadow-2xs transition-all hover:shadow-sm flex flex-col justify-between space-y-3 relative overflow-hidden group ${
                    isInactive ? 'border-slate-200 opacity-80 bg-slate-50/50' : 'border-slate-200/90 hover:border-indigo-300'
                  }`}
                >
                  {/* Top Row: Avatar + Status Badge Top Bar */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <button
                        onClick={() => setViewingStaff(s)}
                        className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white font-black text-sm flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0 hover:scale-105 transition-transform"
                        title="Consulter dossier"
                      >
                        {s.first_name?.charAt(0)}{s.last_name?.charAt(0)}
                      </button>

                      {/* Status Tag - Only rendered if non-active */}
                      {s.status !== 'Actif' && (
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 shadow-xs ${
                          s.status === 'Congé' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                          'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {s.status}
                        </span>
                      )}
                    </div>

                    {/* Full Name & Role - Unclipped & Fluid */}
                    <div className="space-y-1">
                      <h4 
                        onClick={() => setViewingStaff(s)}
                        className="font-black text-slate-900 text-base leading-snug break-words cursor-pointer hover:text-indigo-600 transition-colors"
                        title="Consulter dossier complet"
                      >
                        {fullName}
                      </h4>
                      <div className="flex items-center gap-1.5 text-xs text-indigo-600 font-bold">
                        <Briefcase size={13} className="shrink-0 text-indigo-500" />
                        <span className="break-words">{s.role}</span>
                      </div>
                    </div>

                    {/* Meta Details */}
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-2 text-xs">
                      {/* Contract & Pay */}
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="text-slate-400 font-medium">Contrat :</span>
                        {(() => {
                          const cInfo = getContractDisplayInfo(s);
                          return (
                            <span className={`font-bold px-2 py-0.5 rounded-lg text-[11px] ${cInfo.badgeClass}`}>
                              {cInfo.shortLabel}
                            </span>
                          );
                        })()}
                      </div>
                      {(s as any)._awaitingReconduction && (
                        <div className="flex items-center justify-between text-amber-700">
                          <span className="text-slate-400 font-medium">Session {targetYearLabel} :</span>
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 border border-amber-200 text-amber-800">
                            {(s as any)._reconductionReason === 'awaiting_courses' ? 'Cours à reconduire' : 'À reconduire'}
                          </span>
                        </div>
                      )}

                      {/* Salary Amount */}
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="text-slate-400 font-medium">Salaire Mensuel :</span>
                        <span className="font-mono font-black text-slate-900 text-xs">
                          {`${(s.calculated_base_salary ?? (s.pay_type === 'Horaire' ? ((s.weekly_hours || 0) * (s.amount || 0) * 4) : (s.amount || 0))).toLocaleString()} HTG`}
                        </span>
                      </div>

                      {/* Weekly Hours */}
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="text-slate-400 font-medium">Charge Horaire :</span>
                        <span className="font-bold text-slate-700 flex items-center gap-1">
                          <Clock size={12} className="text-indigo-500" />
                          {s.weekly_hours ? `${s.weekly_hours}h / Semaine` : 'Non renseigné'}
                        </span>
                      </div>

                      {/* Phone & Email */}
                      {(s.phone || s.email) && (
                        <div className="pt-2 flex flex-col gap-1 text-[11px] text-slate-500">
                          {s.phone && (
                            <div className="flex items-center gap-1.5">
                              <Phone size={12} className="text-emerald-600 shrink-0" />
                              <span className="font-mono font-bold text-slate-800">{s.phone}</span>
                            </div>
                          )}
                          {s.email && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Mail size={12} className="text-slate-400 shrink-0" />
                              <span className="truncate">{s.email}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions Bar Footer */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button 
                        onClick={() => setViewingStaff(s)} 
                        className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                        title="Consulter le dossier complet"
                      >
                        <Eye size={16} />
                      </button>
                      {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && (
                        <>
                          <button 
                            onClick={() => navigate(`/personnel/affectation/${s.id}`)} 
                            className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                            title="Affectation de cours"
                          >
                            <BookOpen size={16} />
                          </button>
                          <button 
                            onClick={() => navigate(`/personnel/modifier/${s.id}`)} 
                            className="p-2 text-amber-600 hover:bg-amber-50 rounded-xl transition-all"
                            title="Éditer le profil"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button 
                            onClick={() => setSalaryUpdateTarget(s)} 
                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all"
                            title="Ajuster Salaire"
                          >
                            <TrendingUp size={16} />
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => setSalaryHistoryTarget(s)} 
                        className="p-2 text-slate-600 hover:bg-slate-100 rounded-xl transition-all"
                        title="Historique Salarial"
                      >
                        <History size={16} />
                      </button>
                    </div>

                    {(user.role === UserRole.SUPER_ADMIN || user.role === UserRole.SCHOOL_ADMIN || user.role === UserRole.DIRECTOR) && (
                      <div className="flex items-center gap-1">
                        {s.status === 'Licencié' || s.status === 'Inactif' ? (
                          <button 
                            onClick={() => confirmRehire(s)}
                            disabled={isRehiring}
                            className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-all"
                          >
                            {s.status === 'Inactif' ? 'Réactiver' : 'Ré-embaucher'}
                          </button>
                        ) : (
                          <button 
                            onClick={() => setFireCandidate(s)}
                            className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-all"
                            title="Licencier"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      ) : (
        /* TABLE VIEW (Cartes denses sur mobile, tableau compact sur desktop) */
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:hidden">
            {filteredStaff.map((s) => {
              const fullName = formatStudentName(s.last_name, s.first_name).fullName;
              const cInfo = getContractDisplayInfo(s);
              const salary = s.calculated_base_salary ?? (s.pay_type === 'Horaire' ? ((s.weekly_hours || 0) * (s.amount || 0) * 4) : (s.amount || 0));

              return (
                <div
                  key={s.id}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setViewingStaff(s)}
                        className="w-9 h-9 bg-indigo-100 text-indigo-700 rounded-xl flex items-center justify-center font-black text-xs shrink-0 cursor-pointer"
                      >
                        {s.first_name?.charAt(0)}{s.last_name?.charAt(0)}
                      </button>
                      <div className="min-w-0">
                        <p
                          onClick={() => setViewingStaff(s)}
                          className="font-bold text-slate-900 text-xs leading-snug truncate cursor-pointer hover:text-indigo-600"
                        >
                          {fullName}
                        </p>
                        <p className="text-[11px] font-semibold text-indigo-600 truncate">{s.role}</p>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${cInfo.badgeClass}`}>
                      {cInfo.shortLabel}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                    <span className="font-mono font-black text-slate-900">
                      {salary.toLocaleString()} <span className="text-[10px] text-slate-400 font-sans">HTG</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                      <Clock size={11} className="text-indigo-500" />
                      {s.weekly_hours ? `${s.weekly_hours}h / sem.` : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-0.5">
                      <button type="button" onClick={() => setViewingStaff(s)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer" title="Dossier">
                        <Eye size={15} />
                      </button>
                      {isAdmin && (
                        <>
                          <button type="button" onClick={() => navigate(`/personnel/affectation/${s.id}`)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer" title="Affectations">
                            <BookOpen size={15} />
                          </button>
                          <button type="button" onClick={() => navigate(`/personnel/modifier/${s.id}`)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg cursor-pointer" title="Modifier">
                            <Edit2 size={15} />
                          </button>
                          <button type="button" onClick={() => setSalaryUpdateTarget(s)} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer" title="Ajuster Salaire">
                            <TrendingUp size={15} />
                          </button>
                        </>
                      )}
                      <button type="button" onClick={() => setSalaryHistoryTarget(s)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer" title="Historique">
                        <History size={15} />
                      </button>
                    </div>
                    {isAdmin && (s.status === 'Inactif' || s.status === 'Licencié') && (
                      <button
                        type="button"
                        onClick={() => confirmRehire(s)}
                        disabled={isRehiring}
                        className="px-2 py-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer"
                      >
                        {s.status === 'Inactif' ? 'Réactiver' : 'Ré-embaucher'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block">
            <ResponsiveTableWrapper minWidth="min-w-[680px]" maxHeight="max-h-[65vh]" defaultScrollHeight>
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-900 text-slate-200 text-[11px] font-extrabold tracking-wider border-b border-slate-800 uppercase">
                    <th scope="col" className="px-3.5 py-2.5 whitespace-nowrap">Collaborateur & Rôle</th>
                    <th scope="col" className="px-3 py-2.5 whitespace-nowrap">Statut / Contrat</th>
                    <th scope="col" className="px-3 py-2.5 whitespace-nowrap">Rémunération Mensuelle</th>
                    <th scope="col" className="px-3 py-2.5 whitespace-nowrap">Volume Hebdo</th>
                    <th scope="col" className="px-3.5 py-2.5 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredStaff.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setViewingStaff(s)}
                            className="w-8 h-8 bg-indigo-100 text-indigo-700 hover:bg-indigo-600 hover:text-white rounded-lg flex items-center justify-center font-bold text-[11px] shrink-0 transition-colors cursor-pointer"
                            title="Consulter le dossier complet"
                          >
                            {s.first_name?.charAt(0)}{s.last_name?.charAt(0)}
                          </button>
                          <div className="min-w-0">
                            <p
                              onClick={() => setViewingStaff(s)}
                              className="font-bold text-slate-900 text-[13px] leading-tight cursor-pointer hover:text-indigo-600 transition-colors truncate"
                              title="Consulter le dossier complet"
                            >
                              {formatStudentName(s.last_name, s.first_name).fullName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              <span className="font-semibold text-indigo-700">{s.role}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {(() => {
                            const cInfo = getContractDisplayInfo(s);
                            return (
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${cInfo.badgeClass}`}>
                                {cInfo.shortLabel}
                              </span>
                            );
                          })()}
                          {(s as any)._awaitingReconduction && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80">
                              {(s as any)._reconductionReason === 'awaiting_courses' ? 'Cours à reconduire' : 'À reconduire'}
                            </span>
                          )}
                          {s.status !== 'Actif' && (
                            <span className={`text-[11px] font-bold ${
                              s.status === 'Congé' ? 'text-amber-600' : 'text-rose-600'
                            }`}>
                              ● {s.status}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono font-extrabold text-slate-900 text-xs whitespace-nowrap">
                        {`${(s.calculated_base_salary ?? (s.pay_type === 'Horaire' ? ((s.weekly_hours || 0) * (s.amount || 0) * 4) : (s.amount || 0))).toLocaleString()} HTG`}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-semibold text-slate-800 text-xs flex items-center gap-1">
                          <Clock size={12} className="text-indigo-500 shrink-0" />
                          {s.weekly_hours ? `${s.weekly_hours}h / sem.` : '—'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setViewingStaff(s)}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            title="Consulter dossier complet"
                          >
                            <Eye size={15} />
                          </button>
                          {isAdmin && (
                            <>
                              <button type="button" onClick={() => navigate(`/personnel/affectation/${s.id}`)} className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer" title="Affectations">
                                <BookOpen size={15} />
                              </button>
                              <button type="button" onClick={() => navigate(`/personnel/modifier/${s.id}`)} className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer" title="Modifier">
                                <Edit2 size={15} />
                              </button>
                              <button type="button" onClick={() => setSalaryUpdateTarget(s)} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer" title="Ajuster Salaire">
                                <TrendingUp size={15} />
                              </button>
                              {(s.status === 'Inactif' || s.status === 'Licencié') && (
                                <button
                                  type="button"
                                  onClick={() => confirmRehire(s)}
                                  disabled={isRehiring}
                                  className="px-2 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                                >
                                  {s.status === 'Inactif' ? 'Réactiver' : 'Ré-embaucher'}
                                </button>
                              )}
                            </>
                          )}
                          <button type="button" onClick={() => setSalaryHistoryTarget(s)} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer" title="Historique">
                            <History size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableWrapper>
          </div>
        </>
      )}

      <Modal 
        isOpen={!!deleteCandidate}
        onClose={() => setDeleteCandidate(null)}
        onConfirm={confirmDelete}
        isLoading={isDeleting}
        type="danger"
        title="Supprimer Collaborateur"
        message={`Confirmez-vous la suppression définitive du dossier de ${formatStudentName(deleteCandidate?.last_name, deleteCandidate?.first_name).fullName} ? Cette action est irréversible.`}
        confirmLabel="Oui, Supprimer"
      />

      <Modal 
        isOpen={!!fireCandidate}
        onClose={() => {
          setFireCandidate(null);
          setFireReason('');
          setNoticeAmount('');
        }}
        onConfirm={confirmFire}
        isLoading={isFiring}
        type="danger"
        title="Licencier / Révoquer un employé"
        message={`Vous êtes sur le point de licencier ${formatStudentName(fireCandidate?.last_name, fireCandidate?.first_name).fullName}. Ses accès au système seront révoqués immédiatement.`}
        confirmLabel="Confirmer le licenciement"
      >
        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Motif du licenciement (Obligatoire pour la traçabilité)
            </label>
            <textarea
              value={fireReason}
              onChange={(e) => setFireReason(e.target.value)}
              className="w-full border border-gray-300 rounded-lg p-3 text-sm text-gray-900 bg-white focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
              rows={3}
              placeholder="Ex: Fin de contrat, Faute grave, Restructuration..."
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Montant du préavis (HTG) - Optionnel
            </label>
            <div className="relative">
              <input
                type="number"
                value={noticeAmount}
                onChange={(e) => setNoticeAmount(e.target.value)}
                className="w-full border border-gray-300 rounded-lg p-3 pr-12 text-sm text-gray-900 bg-white focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                placeholder="0.00"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs font-bold">HTG</span>
            </div>
            <p className="text-[10px] text-gray-500 mt-1 italic">
              Ce montant sera enregistré dans le dossier de licenciement pour le calcul final.
            </p>
          </div>
        </div>
      </Modal>

      {selectedSettlement && (
        <SettlementSlip 
          staff={selectedSettlement}
          schoolName={schoolName}
          currentUser={user}
          onClose={() => setSelectedSettlement(null)}
        />
      )}

      {salaryUpdateTarget && (
        <SalaryUpdateModal 
          staff={salaryUpdateTarget}
          user={user}
          isOpen={!!salaryUpdateTarget}
          onClose={() => setSalaryUpdateTarget(null)}
          onSuccess={fetchStaff}
        />
      )}

      {salaryHistoryTarget && (
        <SalaryHistoryModal 
          staff={salaryHistoryTarget}
          isOpen={!!salaryHistoryTarget}
          onClose={() => setSalaryHistoryTarget(null)}
        />
      )}

      {viewingStaff && (
        <StaffDetailModal
          staff={viewingStaff}
          isOpen={!!viewingStaff}
          onClose={() => setViewingStaff(null)}
          user={user}
          onEdit={(id) => navigate(`/personnel/modifier/${id}`)}
          onAssign={(id) => navigate(`/personnel/affectation/${id}`)}
          onUpdateSalary={(st) => setSalaryUpdateTarget(st)}
          onViewSalaryHistory={(st) => setSalaryHistoryTarget(st)}
        />
      )}

      {isReconductionModalOpen && (
        <StaffReconductionModal
          isOpen={isReconductionModalOpen}
          onClose={() => setIsReconductionModalOpen(false)}
          user={user}
          initialTargetYearId={selectedAcademicYear?.id || activeAcademicYear?.id}
          onSuccess={fetchStaff}
        />
      )}
    </div>
  );
};

export default StaffManagement;