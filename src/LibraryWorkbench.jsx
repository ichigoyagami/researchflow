import React, { useEffect, useMemo, useRef, useState } from "react";
import SharedIcon from "./Icon";
import {
  creatorsToStorage,
  normalizeCreators,
  primaryCreatorFamily,
} from "../shared/citations.js";

const Icon=({name,size=15,...props})=><SharedIcon name={name} size={size} {...props}/>;
const formatBytes=(value)=>{const bytes=Number(value)||0;if(bytes<1024)return `${bytes} B`;if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} KB`;return `${(bytes/1024/1024).toFixed(1)} MB`};
const familyName=(source={})=>primaryCreatorFamily(source);
const matches=(source,query)=>!query||`${source.title} ${source.authors} ${source.year} ${source.publication} ${source.doi||""} ${source.isbn||""} ${(source.tags||[]).join(" ")}`.toLowerCase().includes(query.toLowerCase());
const fieldNames=[
  ["type","Item type"],["title","Title"],["year","Year"],["date","Publication date"],
  ["publication","Publication"],["publisher","Publisher"],["volume","Volume"],["issue","Issue"],
  ["pages","Pages"],["edition","Edition"],["place","Place"],["language","Language"],
  ["shortTitle","Short title"],["articleNumber","Article number"],["accessed","Accessed"],
  ["citationKey","Citation key"],["doi","DOI"],["isbn","ISBN"],["issn","ISSN"],["url","URL"],
];

export default function LibraryWorkbench({sources,projects,globalSearch,activeProjectId,request,reload,onOpen,onImport,onNewSource,onTrash,showToast}){
  const [scope,setScope]=useState(activeProjectId?`project:${activeProjectId}`:"all");
  const [selectedId,setSelectedId]=useState(null);
  const [sort,setSort]=useState({key:"title",direction:"asc"});
  const [inspectorTab,setInspectorTab]=useState("Info");
  const [details,setDetails]=useState(null);
  const [draft,setDraft]=useState(null);
  const [busy,setBusy]=useState(false);
  const [tagQuery,setTagQuery]=useState("");
  const [noteDraft,setNoteDraft]=useState({title:"",body:""});
  const [relatedId,setRelatedId]=useState("");
  const [refreshJob,setRefreshJob]=useState(null);
  const [refreshOpen,setRefreshOpen]=useState(false);
  const fileInput=useRef(null);

  useEffect(()=>{if(activeProjectId)setScope(`project:${activeProjectId}`)},[activeProjectId]);
  const tagCounts=useMemo(()=>{
    const counts=new Map();
    sources.forEach(source=>(source.tags||[]).forEach(tag=>counts.set(tag,(counts.get(tag)||0)+1)));
    return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  },[sources]);
  const scoped=useMemo(()=>{
    const now=Date.now(),week=7*86400000;
    let result=sources.filter(source=>{
      if(scope==="recent")return now-new Date(source.added||source.created_at||0).getTime()<week;
      if(scope==="reading")return !["Read","Archived"].includes(source.status);
      if(scope==="favourites")return source.favorite;
      if(scope==="duplicates")return Boolean(source.duplicateOf);
      if(scope==="unfiled")return !source.project;
      if(scope.startsWith("project:"))return source.project===Number(scope.slice(8));
      if(scope.startsWith("tag:"))return (source.tags||[]).includes(scope.slice(4));
      return true;
    }).filter(source=>matches(source,globalSearch));
    const factor=sort.direction==="asc"?1:-1;
    return result.sort((a,b)=>{
      let left=sort.key==="creator"?familyName(a):sort.key==="year"?String(a.year||""):String(a[sort.key]||"");
      let right=sort.key==="creator"?familyName(b):sort.key==="year"?String(b.year||""):String(b[sort.key]||"");
      return left.localeCompare(right,undefined,{numeric:true,sensitivity:"base"})*factor;
    });
  },[sources,scope,globalSearch,sort]);

  useEffect(()=>{
    if(!scoped.some(source=>source.id===selectedId))setSelectedId(scoped[0]?.id||null);
  },[scoped,selectedId]);
  const loadDetails=async(id=selectedId)=>{
    if(!id){setDetails(null);setDraft(null);return}
    try{
      const value=await request(`/api/sources/${id}/details`);
      setDetails(value);
      setDraft({...value.source,citationKey:value.source.citationKey||value.source.citation_key||"",tags:[...(value.source.tags||[])]});
    }catch(error){showToast(error.message)}
  };
  useEffect(()=>{loadDetails()},[selectedId]);
  const select=(id)=>{setDetails(null);setDraft(null);setSelectedId(id);setInspectorTab("Info")};
  const changeSort=(key)=>setSort(current=>current.key===key?{key,direction:current.direction==="asc"?"desc":"asc"}:{key,direction:"asc"});
  const mutate=async(action,success)=>{
    setBusy(true);
    try{await action();await reload();await loadDetails();if(success)showToast(success)}catch(error){showToast(error.message)}finally{setBusy(false)}
  };
  const saveInfo=()=>mutate(()=>request(`/api/sources/${selectedId}`,{method:"PATCH",body:JSON.stringify({...draft,project:draft.project?Number(draft.project):null})}),"Source details saved");
  const toggleFavourite=(source)=>mutate(()=>request(`/api/sources/${source.id}`,{method:"PATCH",body:JSON.stringify({favorite:!source.favorite})}),source.favorite?"Removed from favourites":"Added to favourites");
  const uploadAttachment=(event)=>{
    const file=event.target.files?.[0];event.target.value="";if(!file)return;
    const body=new FormData();body.append("file",file);
    mutate(()=>request(`/api/sources/${selectedId}/attachments`,{method:"POST",body}),`${file.name} attached`);
  };
  const addNote=()=>{
    if(!noteDraft.title.trim()&&!noteDraft.body.trim())return showToast("Write a note first");
    const title=noteDraft.title.trim()||`Notes: ${details.source.title}`;
    mutate(()=>request("/api/notes",{method:"POST",body:JSON.stringify({title,body:noteDraft.body,kind:"Source note",source_id:selectedId,project_id:details.source.project||null})}),"Source note saved");
    setNoteDraft({title:"",body:""});
  };
  const saveTags=()=>{
    const tags=String(draft.tagsText??(draft.tags||[]).join(", ")).split(",").map(value=>value.trim()).filter(Boolean);
    mutate(()=>request(`/api/sources/${selectedId}`,{method:"PATCH",body:JSON.stringify({tags:[...new Set(tags)]})}),"Tags saved");
  };
  const addRelated=()=>{
    if(!relatedId)return;
    mutate(()=>request(`/api/sources/${selectedId}/related`,{method:"POST",body:JSON.stringify({related_id:Number(relatedId)})}),"Related source linked");
    setRelatedId("");
  };
  const selectedSource=sources.find(source=>source.id===selectedId)||null;
  const assignProject=(value)=>{
    const projectId=value?Number(value):null;
    const project=projects.find(item=>item.id===projectId);
    mutate(
      ()=>request(`/api/sources/${selectedId}`,{method:"PATCH",body:JSON.stringify({project:projectId})}),
      project?`Added to ${project.name}`:"Moved to the unfiled library",
    );
  };
  const duplicateTarget=details?.source?.duplicateOf?sources.find(source=>source.id===details.source.duplicateOf):null;
  useEffect(()=>{
    if(!refreshJob?.id||refreshJob.status!=="running")return undefined;
    let stopped=false;
    const poll=async()=>{
      try{
        const next=await request(`/api/library/recalibration/${refreshJob.id}`);
        if(stopped)return;
        setRefreshJob(next);
        if(next.status!=="running"){
          await reload();
          const summary=next.summary||{};
          showToast(`Library refreshed · ${summary.updated||0} updated · ${summary.correctedDoi||0} DOI corrected`);
          await loadDetails();
        }
      }catch(error){if(!stopped)showToast(error.message)}
    };
    const timer=window.setInterval(poll,900);
    poll();
    return()=>{stopped=true;window.clearInterval(timer)};
  },[refreshJob?.id,refreshJob?.status]);
  const startRefresh=async()=>{
    if(refreshJob?.status==="running"){setRefreshOpen(true);return}
    try{
      const job=await request("/api/library/recalibration",{method:"POST",body:"{}"});
      setRefreshJob(job);setRefreshOpen(true);
    }catch(error){showToast(error.message)}
  };
  const cancelRefresh=async()=>{
    if(!refreshJob?.id)return;
    try{await request(`/api/library/recalibration/${refreshJob.id}`,{method:"DELETE"});setRefreshJob(current=>({...current,status:"cancelled"}));showToast("Library refresh cancelled")}
    catch(error){showToast(error.message)}
  };
  const smartItems=[
    ["all","Library","All references",sources.length],
    ["recent","Clock3","Recently added",sources.filter(source=>Date.now()-new Date(source.added||source.created_at||0).getTime()<7*86400000).length],
    ["reading","BookOpen","To read",sources.filter(source=>!["Read","Archived"].includes(source.status)).length],
    ["favourites","Star","Favourites",sources.filter(source=>source.favorite).length],
    ["duplicates","Copy","Duplicate items",sources.filter(source=>source.duplicateOf).length],
    ["unfiled","Inbox","Unfiled items",sources.filter(source=>!source.project).length],
  ];

  return <section className="library-workbench">
    <aside className="library-tree">
      <div className="workbench-heading"><span>LIBRARY</span><button onClick={onNewSource} title="New source"><Icon name="Plus"/></button></div>
      <div className="tree-list">{smartItems.map(([id,icon,label,count])=><button key={id} className={scope===id?"active":""} onClick={()=>setScope(id)}><Icon name={icon}/><span>{label}</span><small>{count}</small></button>)}</div>
      <div className="workbench-heading"><span>PROJECTS</span><button onClick={onImport} title="Import references"><Icon name="Upload"/></button></div>
      <div className="tree-list">{projects.map(project=><button key={project.id} className={scope===`project:${project.id}`?"active":""} onClick={()=>setScope(`project:${project.id}`)}><i style={{background:project.color}}/><span>{project.name}</span><small>{project.sources}</small></button>)}</div>
      <div className="workbench-heading"><span>TAGS</span><Icon name="Tags"/></div>
      <div className="tree-filter"><Icon name="Search"/><input value={tagQuery} onChange={event=>setTagQuery(event.target.value)} placeholder="Filter tags"/></div>
      <div className="tree-list tag-list">{tagCounts.filter(([tag])=>tag.toLowerCase().includes(tagQuery.toLowerCase())).map(([tag,count])=><button key={tag} className={scope===`tag:${tag}`?"active":""} onClick={()=>setScope(`tag:${tag}`)}><Icon name="Tag"/><span>{tag}</span><small>{count}</small></button>)}</div>
    </aside>

    <section className="library-results">
      <div className="library-actionbar">
        <div><b>{scope.startsWith("project:")?projects.find(project=>project.id===Number(scope.slice(8)))?.name||"Project":scope.startsWith("tag:")?scope.slice(4):smartItems.find(item=>item[0]===scope)?.[2]||"Library"}</b><span>{scoped.length} {scoped.length===1?"item":"items"}</span></div>
        <button onClick={onNewSource}><Icon name="Plus"/> New</button>
        <button onClick={onImport}><Icon name="Upload"/> Import</button>
        <button className={refreshJob?.status==="running"?"refresh-running":""} onClick={startRefresh} title="Recheck DOI links and refresh bibliographic metadata"><Icon name="RefreshCw"/> {refreshJob?.status==="running"?"Refreshing…":"Refresh library"}</button>
        <label className="library-project-action" title="Add or move the selected source to a project">
          <Icon name="FolderInput"/>
          <select disabled={!selectedId||busy} value={selectedSource?.project||""} onChange={event=>assignProject(event.target.value)}>
            <option value="">Unfiled</option>
            {projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        <button disabled={!selectedId} onClick={()=>fileInput.current?.click()}><Icon name="Paperclip"/> Attach</button>
        <button disabled={!selectedId} onClick={()=>setInspectorTab("Notes")}><Icon name="StickyNote"/> Note</button>
        <button className="danger" disabled={!selectedId} onClick={()=>onTrash(selectedId)} title="Move selected source to trash"><Icon name="Trash2"/></button>
        <input ref={fileInput} hidden type="file" onChange={uploadAttachment}/>
      </div>
      <div className="library-table-wrap">
        <table className="library-data-table">
          <thead><tr><th className="source-icon"></th>{[["title","Title"],["creator","Creator"],["year","Year"],["publication","Publication"]].map(([key,label])=><th key={key} onClick={()=>changeSort(key)}>{label}{sort.key===key?<Icon name={sort.direction==="asc"?"ChevronUp":"ChevronDown"} size={12}/>:null}</th>)}<th className="source-indicators"></th></tr></thead>
          <tbody>{scoped.map(source=><tr key={source.id} className={selectedId===source.id?"selected":""} onClick={()=>select(source.id)} onDoubleClick={()=>onOpen(source)}>
            <td className="source-icon"><button title="Toggle favourite" onClick={event=>{event.stopPropagation();toggleFavourite(source)}}><Icon name={source.favorite?"Star":"FileText"} fill={source.favorite?"currentColor":"none"}/></button></td>
            <td><b>{source.title}</b><small>{source.type}</small></td><td>{familyName(source)}{(source.creators||[]).length>2?" et al.":""}</td><td>{source.year||"—"}</td><td>{source.publication||source.publisher||"—"}</td>
            <td className="source-indicators">{source.duplicateOf?<Icon name="Copy" title="Potential duplicate"/>:null}{source.attachmentCount?<span title={`${source.attachmentCount} attachments`}><Icon name="Paperclip"/>{source.attachmentCount}</span>:null}{source.noteCount?<span title={`${source.noteCount} notes`}><Icon name="StickyNote"/>{source.noteCount}</span>:null}</td>
          </tr>)}</tbody>
        </table>
        {!scoped.length?<div className="library-empty"><Icon name="Library" size={30}/><b>No references in this view</b><span>Import a bibliography or add a source to get started.</span><button onClick={onImport}>Import references</button></div>:null}
      </div>
    </section>

    <aside className="source-inspector">
      {!details||!draft?<div className="inspector-empty"><Icon name="PanelRight" size={30}/><b>Select a reference</b><span>Its metadata, files, notes and connections will appear here.</span></div>:<>
        <div className="inspector-title"><span><Icon name={draft.type==="Book"?"BookOpen":"FileText"}/></span><div><b>{draft.title||"Untitled source"}</b><small>{draft.type||"Other"} · {draft.year||"No date"}</small></div><button onClick={()=>onOpen(details.source)} title="Open reading workspace"><Icon name="Maximize2"/></button></div>
        {duplicateTarget?<div className="duplicate-alert"><Icon name="Copy"/><span>Potential duplicate of <button onClick={()=>select(duplicateTarget.id)}>{duplicateTarget.title}</button></span></div>:null}
        <div className="inspector-tabs">{[["Info","Info"],["Notes","StickyNote"],["Files","Paperclip"],["Tags","Tag"],["Related","Link2"]].map(([tab,icon])=><button key={tab} className={inspectorTab===tab?"active":""} onClick={()=>setInspectorTab(tab)}><Icon name={icon}/>{tab}{tab==="Notes"&&details.notes.length?<small>{details.notes.length}</small>:tab==="Files"&&details.attachments.length?<small>{details.attachments.length}</small>:tab==="Related"&&details.related.length?<small>{details.related.length}</small>:null}</button>)}</div>
        <div className="inspector-body">
          {inspectorTab==="Info"?<div className="metadata-form">
            <CreatorEditor creators={draft.creators?.length?draft.creators:normalizeCreators([],draft.authors)} onChange={creators=>setDraft({...draft,creators,authors:creatorsToStorage(creators)})}/>
            {fieldNames.map(([key,label])=><label key={key} className={["title","url"].includes(key)?"wide":""}><span>{label}</span>{key==="type"?<select value={draft[key]||"Other"} onChange={event=>setDraft({...draft,[key]:event.target.value})}>{["Journal Article","Book","Book Chapter","Conference Paper","Report","Thesis","Web Page","Dataset","Other"].map(value=><option key={value}>{value}</option>)}</select>:<input value={draft[key]??""} onChange={event=>setDraft({...draft,[key]:event.target.value})}/>}</label>)}
            <label><span>Status</span><select value={draft.status||"Inbox"} onChange={event=>setDraft({...draft,status:event.target.value})}>{["Inbox","To Read","Reading","Needs Review","Read","Archived"].map(value=><option key={value}>{value}</option>)}</select></label>
            <label><span>Project</span><select value={draft.project||""} onChange={event=>setDraft({...draft,project:event.target.value})}><option value="">Unfiled</option>{projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
            <label className="wide"><span>Abstract</span><textarea rows="6" value={draft.abstract||""} onChange={event=>setDraft({...draft,abstract:event.target.value})}/></label>
            {(draft.verificationNotes||[]).length?<div className="verification-history"><b><Icon name="ShieldCheck"/> Import verification</b>{draft.verificationNotes.map(note=><span className={`verification-note ${note.tone||"amber"}`} key={note.code}>{note.label}</span>)}</div>:null}
            <button className="inspector-primary" disabled={busy} onClick={saveInfo}><Icon name="Save"/>{busy?"Saving…":"Save changes"}</button>
          </div>:null}
          {inspectorTab==="Notes"?<div className="inspector-section"><h3>Source notes</h3><input value={noteDraft.title} onChange={event=>setNoteDraft({...noteDraft,title:event.target.value})} placeholder="Note title (optional)"/><textarea rows="5" value={noteDraft.body} onChange={event=>setNoteDraft({...noteDraft,body:event.target.value})} placeholder="Write a note about this source…"/><button className="inspector-primary" disabled={busy} onClick={addNote}><Icon name="Plus"/>Save note</button><div className="inspector-list">{details.notes.map(note=><article key={note.id}><Icon name="StickyNote"/><div><b>{note.title}</b><p>{note.body||"Empty note"}</p><small>{new Date(note.updated_at).toLocaleString()}</small></div></article>)}{!details.notes.length?<p className="section-empty">No notes for this source yet.</p>:null}</div></div>:null}
          {inspectorTab==="Files"?<div className="inspector-section"><h3>Attachments</h3><button className="drop-attachment" onClick={()=>fileInput.current?.click()}><Icon name="UploadCloud" size={24}/><b>Add a file</b><span>PDF, Word, images, spreadsheets and text · up to 100 MB</span></button><div className="inspector-list">{details.attachments.map(file=><article key={file.id}><Icon name="File"/><div><a href={`/api/attachments/${file.id}/file`} download>{file.original_name}</a><small>{formatBytes(file.size_bytes)} · {new Date(file.created_at).toLocaleDateString()}</small></div><button title="Delete attachment" onClick={()=>window.confirm(`Delete ${file.original_name}?`)&&mutate(()=>request(`/api/attachments/${file.id}`,{method:"DELETE"}),"Attachment deleted")}><Icon name="Trash2"/></button></article>)}{!details.attachments.length?<p className="section-empty">No files attached yet.</p>:null}</div></div>:null}
          {inspectorTab==="Tags"?<div className="inspector-section"><h3>Tags</h3><p className="section-help">Separate tags with commas. Tags are saved with this source and appear as library filters.</p><textarea rows="5" value={draft.tagsText??(draft.tags||[]).join(", ")} onChange={event=>setDraft({...draft,tagsText:event.target.value})}/><button className="inspector-primary" disabled={busy} onClick={saveTags}><Icon name="Save"/>Save tags</button><div className="tag-cloud">{(draft.tags||[]).map(tag=><button key={tag} onClick={()=>setScope(`tag:${tag}`)}><Icon name="Tag"/>{tag}</button>)}</div></div>:null}
          {inspectorTab==="Related"?<div className="inspector-section"><h3>Related sources</h3><div className="related-add"><select value={relatedId} onChange={event=>setRelatedId(event.target.value)}><option value="">Choose another reference…</option>{sources.filter(source=>source.id!==selectedId&&!details.related.some(item=>item.id===source.id)).map(source=><option key={source.id} value={source.id}>{source.title}</option>)}</select><button disabled={!relatedId||busy} onClick={addRelated}><Icon name="Plus"/></button></div><div className="inspector-list">{details.related.map(source=><article key={source.id}><Icon name="Link2"/><div><button className="related-title" onClick={()=>select(source.id)}>{source.title}</button><small>{familyName(source)} · {source.year||"n.d."}</small></div><button title="Remove relationship" onClick={()=>mutate(()=>request(`/api/sources/${selectedId}/related/${source.id}`,{method:"DELETE"}),"Relationship removed")}><Icon name="X"/></button></article>)}{!details.related.length?<p className="section-empty">No related sources linked yet.</p>:null}</div></div>:null}
        </div>
      </>}
    </aside>
    {refreshOpen&&refreshJob?<LibraryRefreshDialog job={refreshJob} onClose={()=>setRefreshOpen(false)} onCancel={cancelRefresh}/>:null}
  </section>;
}

function LibraryRefreshDialog({job,onClose,onCancel}){
  const summary=job.summary||{};
  const percent=job.total?Math.round(job.processed/job.total*100):100;
  const label={"doi-corrected":"DOI corrected",updated:"Metadata updated",confirmed:"Confirmed","needs-review":"Needs review","no-doi-found":"No DOI found","duplicate-conflict":"Duplicate conflict",failed:"Check failed"};
  return <div className="modal-back" role="dialog" aria-modal="true" onMouseDown={onClose}>
    <section className="library-refresh-dialog" onMouseDown={event=>event.stopPropagation()}>
      <div className="modal-head"><div><h2>Refresh library metadata</h2><p>ResearchFlow checks DOI records against saved titles, authors, and years. Ambiguous matches are left unchanged.</p></div><button onClick={onClose} title="Close"><Icon name="X"/></button></div>
      <div className="library-refresh-body">
        <div className="refresh-status"><span className={job.status}><Icon name={job.status==="running"?"RefreshCw":job.status==="complete"?"CheckCircle2":"CircleAlert"} className={job.status==="running"?"spin":""}/></span><div><b>{job.status==="running"?`Checking ${Math.min(job.total,job.processed+1)} of ${job.total}`:job.status==="complete"?"Library refresh complete":job.status==="cancelled"?"Refresh cancelled":"Refresh finished with errors"}</b><small>{job.status==="running"?(job.currentTitle||"Preparing library…"):`${job.processed} records checked`}</small></div><strong>{percent}%</strong></div>
        <progress max={Math.max(1,job.total)} value={job.processed}/>
        <div className="refresh-summary"><span><b>{summary.correctedDoi||0}</b>DOIs corrected</span><span><b>{summary.updated||0}</b>Records updated</span><span><b>{summary.unchanged||0}</b>Confirmed</span><span><b>{summary.needsReview||0}</b>Need review</span><span><b>{summary.noDoiFound||0}</b>No DOI found</span><span><b>{summary.failed||0}</b>Unavailable</span></div>
        {job.results?.length?<div className="refresh-results">{[...job.results].reverse().slice(0,20).map((result,index)=><div key={`${result.id||"job"}-${index}`}><Icon name={result.outcome==="doi-corrected"?"BadgeCheck":result.outcome==="failed"?"CircleAlert":"FileCheck2"}/><span><b>{result.title||"Library refresh"}</b><small>{label[result.outcome]||result.outcome}{result.doi?` · ${result.doi}`:""}{result.message?` · ${result.message}`:""}</small></span></div>)}</div>:null}
      </div>
      <footer className="modal-foot">{job.status==="running"?<button className="secondary" onClick={onCancel}>Cancel refresh</button>:null}<button className="primary" onClick={onClose}>{job.status==="running"?"Run in background":"Done"}</button></footer>
    </section>
  </div>
}

function CreatorEditor({creators,onChange}){
  const update=(index,field,value)=>onChange(creators.map((creator,position)=>position===index?{...creator,[field]:value}:creator));
  const remove=(index)=>onChange(creators.filter((_creator,position)=>position!==index));
  const add=()=>onChange([...creators,{given:"",family:"",literal:"",role:"author"}]);
  return <div className="creator-editor">
    <div className="creator-editor-heading"><span>Authors / creators</span><button type="button" onClick={add}><Icon name="Plus"/> Add author</button></div>
    {creators.map((creator,index)=><div className="creator-row" key={index}>
      <span>{index+1}</span>
      <label><small>Given name</small><input value={creator.given||""} onChange={event=>update(index,"given",event.target.value)} placeholder="Laura"/></label>
      <label><small>Family / organisation</small><input value={creator.family||creator.literal||""} onChange={event=>{update(index,creator.literal?"literal":"family",event.target.value)}} placeholder="Bisaillon"/></label>
      <button type="button" className="creator-remove" onClick={()=>remove(index)} title="Remove author"><Icon name="X"/></button>
    </div>)}
    {!creators.length?<button type="button" className="creator-empty" onClick={add}><Icon name="UserPlus"/>Add the first author as a separate creator</button>:null}
    <small>Separate creator records prevent names being dropped or mistaken for one long author.</small>
  </div>;
}
