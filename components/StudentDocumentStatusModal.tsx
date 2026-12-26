import React, { useState, useEffect } from 'react';
import { 
  FileCheck2, CheckCircle2, Clock, XCircle, AlertTriangle, 
  ShieldCheck, Check, Save, Sparkles, RefreshCw, MessageSquare
} from 'lucide-react';
import Modal from './Modal';
import { DocumentStatus, UserProfile, UserRole } from '../types';
import { 
  getDocumentDefinitionsForSchoolType, 
  normalizeStudentDocuments,
  calculateDocumentsCompleteness,
  DocumentDefinition 
} from '../utils/documentRequirements';
import { supabase } from '../supabase';
import { AuditLogger } from '../utils/auditLogger';
import { syncStudentBaseClassIfActiveYear } from '../utils/studentClassSync';
import { toast } from 'sonner';

import { useSchool } from '../contexts/SchoolContext';

interface StudentDocumentStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: any;
  schoolType?: string | null;
  currentUser: UserProfile;
  onSuccess: (updatedDocs: any, updatedStatus?: string) => void;
}

export const StudentDocumentStatusModal: React.FC<StudentDocumentStatusModalProps> = ({
  isOpen,
  onClose,
  student,
  schoolType,
  currentUser,
  onSuccess
}) => {
  const { school } = useSchool();
  const [definitions, setDefinitions] = useState<DocumentDefinition[]>([]);
  const [docStates, setDocStates] = useState<Record<string, {
    status: DocumentStatus;
    notes: string;
  }>>({});
  const [syncStudentStatus, setSyncStudentStatus] = useState(true);
  const [targetStudentStatus, setTargetStudentStatus] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !student) return;

    const defs = getDocumentDefinitionsForSchoolType(schoolType || school?.school_type, school?.global_settings);
    setDefinitions(defs);

    const normalized = normalizeStudentDocuments(student.submitted_documents, schoolType || school?.school_type, school?.global_settings);
    const initialStates: Record<string, { status: DocumentStatus; notes: string }> = {};

    defs.forEach(def => {
      initialStates[def.id] = {
        status: normalized[def.id]?.status || 'EN_ATTENTE',
        notes: normalized[def.id]?.notes || ''
      };
    });

    setDocStates(initialStates);
    setTargetStudentStatus(student.status || 'Actif');
  }, [isOpen, student, schoolType, school?.school_type, school?.global_settings]);

  const handleStatusChange = (docId: string, newStatus: DocumentStatus) => {
    setDocStates(prev => {
      const next = {
        ...prev,
        [docId]: {
          ...prev[docId],
          status: newStatus
        }
      };

      // Automatically suggest target student status based on doc completeness
      const completeness = calculateDocumentsCompleteness(next, schoolType || school?.school_type, school?.global_settings);
      if (completeness.hasRejection) {
        setTargetStudentStatus('Inactif');
      } else if (completeness.isComplete) {
        setTargetStudentStatus('Actif');
      } else {
        setTargetStudentStatus('Actif');
      }

      return next;
    });
  };

  const handleNotesChange = (docId: string, notes: string) => {
    setDocStates(prev => ({
      ...prev,
      [docId]: {
        ...prev[docId],
        notes
      }
    }));
  };

  const handleSetAll = (status: DocumentStatus) => {
    setDocStates(prev => {
      const next: Record<string, { status: DocumentStatus; notes: string }> = {};
      definitions.forEach(def => {
        next[def.id] = {
          status,
          notes: prev[def.id]?.notes || ''
        };
      });
      if (status === 'VALIDE') {
        setTargetStudentStatus('Actif');
      } else if (status === 'REJETE') {
        setTargetStudentStatus('Inactif');
      } else {
        setTargetStudentStatus('Actif');
      }
      return next;
    });
  };

  const completeness = calculateDocumentsCompleteness(docStates, schoolType || school?.school_type, school?.global_settings);

  const handleSave = async () => {
    if (!student) return;
    setIsSaving(true);

    try {
      const now = new Date().toISOString();
      const updatedSubmittedDocs: Record<string, any> = {};

      definitions.forEach(def => {
        const state = docStates[def.id] || { status: 'EN_ATTENTE', notes: '' };
        updatedSubmittedDocs[def.id] = {
          name: def.name,
          status: state.status,
          notes: state.notes.trim(),
          updated_at: now,
          updated_by: currentUser.full_name || currentUser.email
        };
      });

      const updatePayload: Record<string, any> = {
        submitted_documents: updatedSubmittedDocs
      };

      let finalStudentStatus = student.status;
      let targetEnrollmentStatus: string | null = null;
      if (syncStudentStatus && targetStudentStatus && targetStudentStatus !== student.status) {
        updatePayload.status = targetStudentStatus;
        targetEnrollmentStatus = targetStudentStatus === 'Actif' ? 'ACTIVE' : targetStudentStatus === 'Rejeté' ? 'REJECTED' : 'PENDING_VALIDATION';
        finalStudentStatus = targetStudentStatus;
      }

      // Update student table
      const { error: studentError } = await supabase
        .from('students')
        .update(updatePayload)
        .eq('id', student.id)
        .eq('school_id', currentUser.school_id);

      if (studentError) throw studentError;

      // Synchronize enrollments if status changed
      if (syncStudentStatus && targetEnrollmentStatus) {
        await supabase
          .from('enrollments')
          .update({ status: targetEnrollmentStatus })
          .eq('student_id', student.id);

        if (targetEnrollmentStatus === 'ACTIVE') {
          await syncStudentBaseClassIfActiveYear({
            studentId: student.id,
            schoolId: currentUser.school_id,
            academicYearId: student.solvency?.targetYearId || null,
          });
        }
      }

      // Log to Audit trail
      AuditLogger.log({
        school_id: currentUser.school_id,
        user_id: currentUser.id,
        action: 'UPDATE',
        entity_type: 'student',
        entity_id: student.id,
        details: {
          type: 'update_documents_status',
          documents: updatedSubmittedDocs,
          completeness,
          new_student_status: finalStudentStatus
        }
      });

      toast.success("Pièces justificatives mises à jour avec succès !");
      onSuccess(updatedSubmittedDocs, finalStudentStatus);
      onClose();
    } catch (err: any) {
      console.error("Erreur lors de la mise à jour des pièces :", err);
      toast.error("Erreur lors de l'enregistrement : " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 animate-in fade-in duration-200">
      <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs" onClick={onClose} />
      
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200 border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
              <FileCheck2 size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-slate-900 leading-tight truncate">
                Pièces Justificatives
              </h2>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                <span className="font-bold text-slate-700">{student?.first_name} {student?.last_name}</span> • <span className="font-mono">{student?.id?.substring(0, 8)}</span>
              </p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded-lg transition-colors cursor-pointer"
          >
            <XCircle size={20} />
          </button>
        </div>

        {/* Action Bar */}
        <div className="px-5 py-2.5 bg-indigo-50/35 border-b border-indigo-100/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSetAll('VALIDE')}
              className="px-2.5 py-1 text-[11px] font-bold bg-emerald-100/80 text-emerald-800 hover:bg-emerald-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 size={12} /> Tout valider
            </button>
            <button
              type="button"
              onClick={() => handleSetAll('EN_ATTENTE')}
              className="px-2.5 py-1 text-[11px] font-bold bg-amber-100/80 text-amber-800 hover:bg-amber-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
            >
              <Clock size={12} /> Tout en attente
            </button>
          </div>

          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border whitespace-nowrap ${
            completeness.isComplete ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
            completeness.hasRejection ? 'bg-rose-50 text-rose-700 border-rose-200' :
            'bg-amber-50 text-amber-700 border-amber-200'
          }`}>
            {completeness.isComplete ? <CheckCircle2 size={12} className="text-emerald-600" /> :
             completeness.hasRejection ? <XCircle size={12} className="text-rose-600" /> :
             <Clock size={12} className="text-amber-600" />}
            {completeness.validatedCount}/{completeness.total} validée{completeness.validatedCount > 1 ? 's' : ''}
            {completeness.rejectedCount > 0 && ` • ${completeness.rejectedCount} rejetée${completeness.rejectedCount > 1 ? 's' : ''}`}
          </span>
        </div>

        {/* Documents List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {definitions.map((def) => {
            const current = docStates[def.id] || { status: 'EN_ATTENTE', notes: '' };
            const isValide = current.status === 'VALIDE';
            const isRejete = current.status === 'REJETE';
            const isAttente = current.status === 'EN_ATTENTE';

            return (
              <div 
                key={def.id}
                className={`p-3 rounded-xl border border-l-[3px] transition-all space-y-2 ${
                  isValide ? 'bg-emerald-50/30 border-emerald-200/80 border-l-emerald-500' :
                  isRejete ? 'bg-rose-50/30 border-rose-200/80 border-l-rose-500' :
                  'bg-slate-50/70 border-slate-200/80 border-l-amber-400'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0" title={def.description || def.name}>
                    <span className="text-xs sm:text-[13px] font-bold text-slate-900 truncate">{def.name}</span>
                    {def.required && (
                      <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-600 shrink-0">
                        Exigé
                      </span>
                    )}
                  </div>

                  <div className="flex items-center bg-white p-0.5 rounded-lg border border-slate-200 self-start sm:self-center shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStatusChange(def.id, 'VALIDE')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isValide ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                      }`}
                    >
                      <CheckCircle2 size={12} /> Validé
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(def.id, 'EN_ATTENTE')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isAttente ? 'bg-amber-500 text-white' : 'text-slate-600 hover:bg-amber-50 hover:text-amber-700'
                      }`}
                    >
                      <Clock size={12} /> Attente
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange(def.id, 'REJETE')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                        isRejete ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-rose-50 hover:text-rose-700'
                      }`}
                    >
                      <XCircle size={12} /> Rejeté
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <MessageSquare size={12} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={current.notes}
                    onChange={(e) => handleNotesChange(def.id, e.target.value)}
                    placeholder={isRejete ? "Motif du rejet..." : "Note (facultatif)..."}
                    className={`w-full px-2.5 py-1 text-[11px] rounded-lg border outline-none transition-all ${
                      isRejete 
                        ? 'bg-rose-50/50 border-rose-200 text-rose-900 placeholder:text-rose-400 focus:border-rose-400 focus:bg-white' 
                        : 'bg-white border-slate-200 text-slate-800 placeholder:text-slate-400 focus:border-indigo-400'
                    }`}
                  />
                </div>
              </div>
            );
          })}

          {/* Compact Student Status Sync */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 mt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input 
                  type="checkbox"
                  checked={syncStudentStatus}
                  onChange={(e) => setSyncStudentStatus(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800">
                  Synchroniser le statut
                </span>
              </label>

              {syncStudentStatus && (
                <select
                  value={targetStudentStatus}
                  onChange={(e) => setTargetStudentStatus(e.target.value)}
                  className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="Actif">Actif</option>
                  <option value="PENDING_VALIDATION">En attente</option>
                  <option value="Rejeté">Rejeté</option>
                  <option value="Inactif">Inactif</option>
                </select>
              )}
            </div>

            {syncStudentStatus && targetStudentStatus === 'Actif' && !completeness.isComplete && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                <span>Certaines pièces restent incomplètes.</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50/90 border-t border-slate-100 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <RefreshCw size={13} className="animate-spin" />
                <span>Enregistrement...</span>
              </>
            ) : (
              <>
                <Save size={13} />
                <span>Enregistrer</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudentDocumentStatusModal;
