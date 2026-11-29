"use client";

import { useEffect, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { Clock, MapPin, AlertTriangle, FileText, CheckCircle, Camera, Activity, ArrowUpCircle, Wrench } from "lucide-react";
import Image from "next/image";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { formatDistanceToNow } from "date-fns";
import { toast } from "react-hot-toast";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { useParams } from "next/navigation";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import Link from "next/link";
import { severityBadgeText } from "@/lib/severity";
import { STATUS_LABEL } from "@/lib/defects";

type DetailedDefect = {
  id: string;
  title: string;
  description: string;
  category: string;
  defect_type: string;
  severity: number;
  affected_area_sqm: number | null;
  status: string;
  created_at: string;
  photos: string[];
  location_lat: number | null;
  location_lng: number | null;
  campus_zones: { name: string } | null;
  assignee: { full_name: string, role: string } | null;
  reporter: { full_name: string } | null;
};

export default function DefectDetailsPage() {
  const params = useParams<{ id: string }>();
  const defectId = params.id;
  const [defect, setDefect] = useState<DetailedDefect | null>(null);
  const [linkedEvidence, setLinkedEvidence] = useState<Array<{ id: string; title: string; description: string; before_image_url: string; after_image_url: string | null; before_caption?: string | null; after_caption?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const fetchDefectDetails = async () => {
      if (!defectId) {
        setLoading(false);
        return;
      }

      const supabase = createSupabaseClient();
      const { data, error } = await supabase
        .from("defects")
        .select(`
          *,
          campus_zones(name),
          assignee:users!defects_assigned_to_fkey(full_name, role),
          reporter:users!defects_reported_by_fkey(full_name)
        `)
        .eq("id", defectId)
        .single();

      if (data && !error) {
        setDefect(data as unknown as DetailedDefect);
        const { data: evidence } = await supabase
          .from("evidence_gallery")
          .select("id, title, description, before_image_url, after_image_url, before_caption, after_caption")
          .eq("defect_id", defectId)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: false });
        setLinkedEvidence((evidence ?? []) as Array<{ id: string; title: string; description: string; before_image_url: string; after_image_url: string | null; before_caption?: string | null; after_caption?: string | null }>);
      } else {
        console.error("Defect details load failed.");
      }
      setLoading(false);
    };

    fetchDefectDetails();
  }, [defectId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <p className="p-12 text-center text-text3">Loading defect…</p>
      </div>
    );
  }

  const handleUpdateStatus = async (newStatus: string) => {
    if (!defect) return;
    setUpdating(true);
    const supabase = createSupabaseClient();
    const previousStatus = defect.status;
    
    // Check if transition is valid or required
    if (defect.status === newStatus) {
       toast("Defect is already in this state.");
       setUpdating(false);
       return;
    }

    const { error } = await supabase
       .from("defects")
       .update({ status: newStatus })
       .eq("id", defect.id);

    if (error) {
       console.error("Error updating status.");
       toast.error("Failed to update status. Check logs.");
    } else {
       const { data: { session } } = await supabase.auth.getSession();
       if (session?.user?.id) {
         await logActivityEvent(supabase, {
           eventType: "defect_status_updated",
           entityType: "defect",
           entityId: defect.id,
           title: `Updated defect ${defect.id} status to ${newStatus}`,
           actorId: session.user.id,
           details: {
             oldStatus: previousStatus,
             newStatus,
           },
           isRelevant: true,
         });
       }

       setDefect({ ...defect, status: newStatus });
       toast.success(`Defect updated to ${newStatus.replace(/_/g, ' ')}!`);
    }
    setUpdating(false);
  };

  if (!defect) {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        <Breadcrumbs className="mb-8" />
        <div className="rounded-xl border border-danger/20 bg-danger/5 p-8 text-center">
          <p className="font-semibold text-textDefault">This defect could not be found.</p>
          <p className="mt-1 text-sm text-text2">It may have been deleted, or the link is wrong.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link href="/dashboard/defects" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
              Back to defects
            </Link>
            <button type="button" onClick={() => window.location.reload()} className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-textDefault hover:border-text3 transition-colors">
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 pb-20">
      <Breadcrumbs className="mb-8" />
      
      <div className="bg-bg2 border border-soft rounded-xl overflow-hidden">
         
         {/* HEADER */}
         <div className="p-4 sm:p-8 border-b border-soft">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-3 mb-2">
                   <span className="px-2 py-1 uppercase tracking-wider text-[10px] font-bold bg-bg3 text-text2 rounded border border-soft">
                      {defect.id}
                   </span>
                   <span className="px-2 py-1 uppercase tracking-wider text-[10px] font-bold bg-primary/10 text-primary rounded border border-primary/20">
                      {STATUS_LABEL[defect.status] ?? defect.status.replace(/_/g, ' ')}
                   </span>
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-textDefault">{defect.title}</h1>
                <p className="mt-2 text-sm font-semibold text-text2 capitalize">{defect.category} › {defect.defect_type}{defect.campus_zones?.name ? ` · ${defect.campus_zones.name}` : ""}</p>
                <div className="flex items-center gap-2 mt-2 text-text3 text-xs font-mono">
                  <Clock size={12} />
                  <span title={new Date(defect.created_at).toLocaleString()}>
                    Reported {formatDistanceToNow(new Date(defect.created_at), { addSuffix: true })} · {new Date(defect.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-start text-left md:items-end md:text-right shrink-0">
                 <div className="text-[10px] text-text3 font-mono uppercase tracking-wider mb-1">Structural Severity</div>
                 <span className={`px-3 py-1.5 rounded font-bold font-mono text-sm border ${defect.severity >= 5 ? "bg-danger/20 text-danger border-danger/30" : defect.severity === 4 ? "bg-warning/20 text-warning border-warning/30" : "bg-bg3 text-text2 border-soft"}`}>{severityBadgeText(defect.severity)}</span>
              </div>
            </div>
         </div>

         {/* MAIN CONTENT GRID */}
         <div className="p-4 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
            
            {/* LEFT COLUMN: Metadata & Map */}
            <div className="col-span-1 space-y-6">
               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Geospatial Data</h3>
                  <div className="bg-bg rounded-lg border border-soft p-4 space-y-3">
                    <div className="flex items-start gap-2">
                       <MapPin size={16} className="text-primary shrink-0 mt-0.5" />
                       <div>
                         <div className="font-bold text-sm text-textDefault">{defect.campus_zones?.name || "Unmapped Zone"}</div>
                         <div className="text-xs text-text2 capitalize">{defect.category} &gt; {defect.defect_type}</div>
                       </div>
                    </div>
                    {defect.location_lat && defect.location_lng ? (
                      <div className="pt-3 border-t border-soft">
                        <div className="text-xs text-text3 font-mono mb-2">GPS: {defect.location_lat}, {defect.location_lng}</div>
                        <a 
                          href={`https://www.google.com/maps/search/?api=1&query=${defect.location_lat},${defect.location_lng}`}
                          target="_blank" rel="noreferrer"
                          className="block text-center text-xs bg-primary/10 text-primary hover:bg-primary hover:text-white transition-colors py-2 rounded font-bold"
                        >
                          Launch in Maps
                        </a>
                      </div>
                    ) : (
                      <div className="pt-3 border-t border-soft">
                        <p className="text-xs text-text3">No GPS recorded for this defect.</p>
                      </div>
                    )}
                  </div>
               </div>

               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Personnel Info</h3>
                  <div className="bg-bg rounded-lg border border-soft p-4 space-y-4">
                     <div>
                       <div className="text-[10px] text-text3 uppercase tracking-wider mb-1">Reported by</div>
                       <div className="text-sm font-semibold text-textDefault">
                         {defect.reporter?.full_name || "Unknown"}
                       </div>
                     </div>
                     <div>
                       <div className="text-[10px] text-text3 uppercase tracking-wider mb-1">Assigned Supervising Officer</div>
                       <div className="flex items-center gap-2">
                         <div className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold border border-primary/30">
                           {defect.assignee?.full_name ? defect.assignee.full_name.charAt(0) : "?"}
                         </div>
                         <div>
                           <div className="text-sm font-semibold text-textDefault">
                             {defect.assignee?.full_name || "Unassigned"}
                           </div>
                           {defect.assignee?.role && (
                             <div className="text-xs capitalize text-text3">{defect.assignee.role.replace(/_/g, " ")}</div>
                           )}
                         </div>
                       </div>
                     </div>
                  </div>
               </div>

               <div>
                 <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1">Measurements</h3>
                 {defect.affected_area_sqm ? (
                   <div className="text-xl font-bold font-mono text-textDefault">{defect.affected_area_sqm} <span className="text-text3 text-sm">m²</span></div>
                 ) : (
                   <p className="text-sm text-text3">Affected area not recorded.</p>
                 )}
               </div>
            </div>

            {/* RIGHT COLUMN: Notes & Photos */}
            <div className="col-span-1 md:col-span-2 space-y-8">
               
               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                    <FileText size={14} /> Official Engineering Notes
                  </h3>
                  <div className="bg-bg border border-soft rounded-lg p-5">
                     <p className="text-text2 text-sm leading-relaxed whitespace-pre-wrap">
                       {defect.description}
                     </p>
                  </div>
               </div>

               <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                    <Camera size={14} /> Photographic Evidence{defect.photos && defect.photos.length > 0 ? ` (${defect.photos.length})` : ""}
                  </h3>
                  
                  {defect.photos && defect.photos.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {defect.photos.map((url, i) => (
                        <a key={i} href={url} target="_blank" rel="noreferrer" className="relative block aspect-video rounded-lg border border-soft overflow-hidden bg-black group" aria-label={`Open photo ${i + 1} full size`}>
                          <Image src={url && url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(url) : url} alt={`Defect photo ${i + 1}`} fill className="object-cover group-hover:scale-105 transition-transform duration-500" />
                          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3 text-xs text-white/90 font-mono">
                            Photo {i + 1} — tap to open full size
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-text3 italic p-8 text-center bg-bg rounded-lg border border-dashed border-soft">
                      No photographic evidence attached to this database record.
                    </div>
                  )}
               </div>

               {linkedEvidence.length > 0 && (
                 <div>
                   <h3 className="text-xs font-mono uppercase tracking-wider text-text3 mb-3 border-b border-soft pb-1 flex items-center gap-2">
                     <Camera size={14} /> Linked Repair Evidence
                   </h3>
                   <div className="space-y-4">
                     {linkedEvidence.map((item) => (
                       <div key={item.id} className="rounded-lg border border-soft bg-bg p-4">
                         <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                           <h4 className="text-sm font-bold text-textDefault">{item.title}</h4>
                           <a href={`/evidence#evidence-${item.id}`} className="text-xs font-semibold text-accent hover:text-accent2">
                             View in the evidence gallery →
                           </a>
                         </div>
                         <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                           <div>
                             <span className="mb-1.5 block text-[10px] font-mono uppercase tracking-wider text-text3">Before</span>
                             <div className="relative aspect-[4/3] overflow-hidden rounded-md border border-soft bg-black">
                               <Image src={item.before_image_url && item.before_image_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(item.before_image_url) : item.before_image_url} alt={`${item.title} before`} fill className="object-cover" />
                             </div>
                             {item.before_caption ? (
                               <p className="mt-1.5 text-xs leading-relaxed text-text2">{item.before_caption}</p>
                             ) : null}
                           </div>
                           <div>
                             <span className="mb-1.5 block text-[10px] font-mono uppercase tracking-wider text-text3">After</span>
                             {item.after_image_url ? (
                               <div className="relative aspect-[4/3] overflow-hidden rounded-md border border-soft bg-black">
                                 <Image src={item.after_image_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(item.after_image_url) : item.after_image_url} alt={`${item.title} after`} fill className="object-cover" />
                               </div>
                             ) : (
                               <div className="flex aspect-[4/3] w-full items-center justify-center rounded-md border border-dashed border-soft bg-bg3 text-xs text-text3">
                                 After photo pending
                               </div>
                             )}
                             {item.after_caption ? (
                               <p className="mt-1.5 text-xs leading-relaxed text-text2">{item.after_caption}</p>
                             ) : null}
                           </div>
                         </div>
                         <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-text2">{item.description}</p>
                       </div>
                     ))}
                   </div>
                 </div>
               )}

            </div>
         </div>
         
         {/* FOOTER ACTIONS */}
         <div className="p-6 bg-bg border-t border-soft flex flex-col sm:flex-row items-center justify-between gap-4">
           <div className="text-xs text-text3 font-mono flex items-center gap-2">
             <AlertTriangle size={14} className="text-warning"/>
             This structural data is confidential FUTA infrastructure data.
           </div>
           
           <div className="flex flex-wrap gap-3">
             <button 
               onClick={() => handleUpdateStatus('assessed')}
               disabled={updating || defect.status === 'assessed'}
               className="px-4 py-2 bg-primary/10 border border-primary/20 hover:border-primary hover:text-primary text-primary text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
             >
               <Activity size={16}/> Under Assessment
             </button>
             <button 
               onClick={() => handleUpdateStatus('escalated')}
               disabled={updating || defect.status === 'escalated'}
               className="px-4 py-2 bg-danger/10 border border-danger/20 hover:border-danger hover:text-danger text-danger text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
             >
               <ArrowUpCircle size={16}/> Escalate
             </button>
             <button 
               onClick={() => handleUpdateStatus('acknowledged_by_works')}
               disabled={updating || defect.status === 'acknowledged_by_works'}
               className="px-4 py-2 bg-accent/10 border border-accent/20 hover:border-accent hover:text-accent text-accent text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
             >
               <Wrench size={16}/> Notify Works
             </button>
             {defect.status === 'resolved' && (
               <button
                 onClick={() => handleUpdateStatus('reported')}
                 disabled={updating}
                 className="px-4 py-2 bg-warning/10 border border-warning/20 hover:border-warning hover:text-warning text-warning text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
               >
                 <ArrowUpCircle size={16}/> Reopen
               </button>
             )}
             <button 
               onClick={() => handleUpdateStatus('resolved')}
               disabled={updating || defect.status === 'resolved'}
               className="px-4 py-2 bg-success/10 border border-success/20 hover:border-success hover:text-success text-success text-sm font-bold rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
             >
               <CheckCircle size={16}/> Mark Resolved
             </button>
           </div>
         </div>
      </div>
    </div>
  );
}
