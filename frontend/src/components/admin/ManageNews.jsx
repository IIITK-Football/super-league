import React, { useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { Newspaper, Trash2, Plus, Image as ImageIcon, Type, Quote, UploadCloud } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';
import { readImageSize } from '../../lib/imageSize';
import { shrinkImage } from '../../lib/shrinkImage';
import { fieldClass, primaryClass, secondaryClass } from '../ui/controls';
import { Menu } from '../ui/Menu';
import { Notice, useConfirm } from './kit';
const API_URL = API_BASE_URL;

// The cover of every article is exactly this size (images inside the article can be any size).
export const COVER = { width: 1024, height: 512 };


export default function ManageNews() {
  const confirm = useConfirm();
  const [outcome, setOutcome] = useState(null); // { tone, text }: what happened to the last publish or delete
  const { data: newsResp, refetch: refetchNews } = useApi('/news'); 
  const { data: newsScope } = useApi('/league');
  const publicationSeasons = newsScope?.data?.seasons ?? [];
  const newsList = newsResp?.data || [];

  const [loading, setLoading] = useState(false);
  const [heroImageFile, setHeroImageFile] = useState(null);
  const [coverError, setCoverError] = useState('');

  // Takes the chosen cover only when it is exactly the required size; otherwise says which size it has and keeps none.
  const chooseCover = async (event) => {
    const input = event.target;
    const file = input.files?.[0] ?? null;
    setHeroImageFile(null);
    setCoverError('');
    if (!file) return;
    try {
      const size = await readImageSize(file);
      if (size.width !== COVER.width || size.height !== COVER.height) {
        setCoverError(`The cover must be exactly ${COVER.width}×${COVER.height} pixels. This one is ${size.width}×${size.height}.`);
        input.value = '';
        return;
      }
      setHeroImageFile(file);
    } catch (err) {
      setCoverError(err?.message || 'That file could not be read as an image.');
      input.value = '';
    }
  };
  const [form, setForm] = useState({ title: '', summary: '', category: 'Official Editorial', seasonId: '' });
  
  // The Lego Blocks!
  const [contentBlocks, setContentBlocks] = useState([{ id: Date.now(), type: 'paragraph', value: '' }]);

  const addBlock = (type) => {
    setContentBlocks([...contentBlocks, { id: Date.now(), type, value: '', url: '', alt: '', author: '', file: null }]);
  };

  const updateBlock = (id, field, value) => {
    setContentBlocks(blocks => blocks.map(b => b.id === id ? { ...b, [field]: value } : b));
  };

  const removeBlock = (id) => {
    setContentBlocks(blocks => blocks.filter(b => b.id !== id));
  };

  // Uploads one image through the API, which stores it in the news bucket and returns its public URL.
  const uploadImage = async (file, purpose) => {
    if (!file) return null;
    const { data: { session } } = await supabase.auth.getSession();
    const body = new FormData();
    body.append('image', await shrinkImage(file, { maxSide: 1600, photo: true }));
    if (purpose) body.append('purpose', purpose);
    const res = await fetch(`${API_URL}/admin/newsletter/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session?.access_token}` },
      body,
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.publicUrl) throw new Error(result.error || 'Could not upload the image.');
    return result.publicUrl;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!heroImageFile) {
      setCoverError(`An article needs a cover image of exactly ${COVER.width}×${COVER.height} pixels.`);
      return;
    }
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      // 1. Upload the cover (Now goes to R2!)
      let finalHeroUrl = await uploadImage(heroImageFile, 'cover');

      // 2. Upload any images embedded inside the content blocks! (Now goes to R2!)
      const processedBlocks = await Promise.all(contentBlocks.map(async (block) => {
        if (block.type === 'image' && block.file) {
          const blockImageUrl = await uploadImage(block.file);
          return { type: 'image', url: blockImageUrl, alt: block.alt };
        }
        // If it's a paragraph or quote, just return the text
        if (block.type === 'paragraph') return { type: 'paragraph', value: block.value };
        if (block.type === 'quote') return { type: 'quote', value: block.value, author: block.author };
        return block;
      }));

      // 3. Send to API
      const res = await fetch(`${API_URL}/admin/newsletter`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
        body: JSON.stringify({ 
          title: form.title, 
          summary: form.summary, 
          category: form.category,
          season_id: form.seasonId || null,
          image_url: finalHeroUrl, 
          content: processedBlocks
        })
      });

      if (res.ok) {
        setOutcome({ tone: 'good', text: 'Article published.' });
        refetchNews();
        setForm({ title: '', summary: '', category: 'Official Editorial', seasonId: '' });
        setHeroImageFile(null);
        setCoverError('');
        setContentBlocks([{ id: Date.now(), type: 'paragraph', value: '' }]);
      } else {
        const errData = await res.json();
        setOutcome({ tone: 'bad', text: `The article was not published: ${errData.message}` });
      }
    } catch (err) {
      setOutcome({ tone: 'bad', text: err?.message ? `The article was not published: ${err.message}` : 'The article was not published. Try again.' });
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!(await confirm({ title: 'Delete this article?', body: 'It is removed for good.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await fetch(`${API_URL}/admin/newsletter?id=${id}`, { 
        method: 'DELETE', 
        credentials: 'include', 
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      refetchNews();
    } catch (err) {
      setOutcome({ tone: 'bad', text: 'The article was not deleted. Try again.' });
    }
  };

  return (
    <div className=" space-y-8 animate-in fade-in duration-500">
      
      {/* THE ARTICLE EDITOR */}
      <div className="bg-surface-card border border-rule rounded-card p-6">
        <h3 className="flex items-center gap-2 display m-0 text-card-title mb-6">
          <Newspaper size={16} className="text-accent" /> Write Article
        </h3>
        
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4">
            <input type="text" placeholder="Headline / Title" required value={form.title} onChange={e => setForm({...form, title: e.target.value})} className={`${fieldClass} w-full`} />
            <textarea placeholder="Short Summary (Subtitle)" required value={form.summary} onChange={e => setForm({...form, summary: e.target.value})} className={`${fieldClass} w-full h-20 resize-none`} />
            <div className="bg-surface-card border border-rule rounded-card px-4 py-3 flex flex-wrap items-center gap-3">
              {publicationSeasons.length > 0 && <label className="grid gap-2">
                Publish to
                <select className={fieldClass} value={form.seasonId} onChange={(event) => setForm({ ...form, seasonId: event.target.value })}>
                  <option value="">Whole league</option>
                  {publicationSeasons.map((season) => <option key={season.id} value={season.id}>{season.name}</option>)}
                </select>
              </label>}
              <span className="text-note font-bold text-fg-secondary uppercase tracking-normal min-w-[100px]">Category</span>
              <Menu label="Category" value={form.category} onChange={(category) => setForm({ ...form, category })} className="min-w-[220px] flex-1"
                options={['Official Editorial', 'Match Report', 'Transfer News', 'Satire', 'News', 'Announcement'].map((c) => ({ value: c, label: c }))} />
            </div>
            
            <div className="bg-surface-card border border-rule rounded-card px-4 py-3 grid gap-2">
              <div className="flex items-center gap-3">
                <span className="text-note font-bold text-fg-secondary uppercase tracking-normal min-w-[100px]">Cover image</span>
                <UploadCloud size={16} className="text-fg-secondary" />
              </div>
              <input type="file" aria-label="Cover image" aria-required="true" aria-describedby="cover-hint" accept="image/png,image/jpeg,image/webp" onChange={chooseCover} className="w-full min-w-0 max-w-full text-sm text-fg-secondary file:mr-4 file:py-1 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-surface-card file:text-fg hover:file:bg-surface-row-hover" />
              <p id="cover-hint" className="m-0 text-note text-fg-secondary">{`Required. Exactly ${COVER.width}×${COVER.height} pixels, PNG, JPEG or WebP.${heroImageFile ? ` Chosen: ${heroImageFile.name}.` : ''}`}</p>
              {coverError && <p role="alert" className="m-0 text-note text-danger">{coverError}</p>}
            </div>
          </div>

          <div className="border-t border-rule pt-6 space-y-4">
            <h4 className="text-xs display tracking-normal text-fg-secondary">Article Content</h4>
            
            {contentBlocks.map((block, index) => (
              <div key={block.id} className="relative group bg-surface-card border border-rule rounded-card p-4 transition-all hover:border-rule">
                <button type="button" onClick={() => removeBlock(block.id)} className="absolute -right-2 -top-2 bg-danger text-fg rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"><Trash2 size={12} /></button>
                
                {block.type === 'paragraph' && (
                  <textarea placeholder="Write a paragraph..." required value={block.value} onChange={e => updateBlock(block.id, 'value', e.target.value)} className={`${fieldClass} w-full resize-none`} />
                )}
                
                {block.type === 'quote' && (
                  <div className="space-y-2 border-l-4 border-accent pl-4">
                    <textarea placeholder="Enter quote text..." required value={block.value} onChange={e => updateBlock(block.id, 'value', e.target.value)} className={`${fieldClass} w-full resize-none`} />
                    <input type="text" placeholder="Author / Speaker" required value={block.author} onChange={e => updateBlock(block.id, 'author', e.target.value)} className={`${fieldClass} w-full`} />
                  </div>
                )}
                
                {block.type === 'image' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <ImageIcon size={16} className="text-fg-secondary" />
                      <input type="file" accept="image/*" required onChange={e => updateBlock(block.id, 'file', e.target.files[0])} className="w-full text-sm text-fg-secondary file:mr-4 file:py-1 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-surface-card file:text-fg" />
                    </div>
                    <input type="text" placeholder="Image Caption / Alt Text" required value={block.alt} onChange={e => updateBlock(block.id, 'alt', e.target.value)} className={`${fieldClass} w-full`} />
                  </div>
                )}
              </div>
            ))}

            {/* BLOCK CONTROLS */}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => addBlock('paragraph')} className={secondaryClass}><Type size={14} /> Add Paragraph</button>
              <button type="button" onClick={() => addBlock('quote')} className={secondaryClass}><Quote size={14} /> Add Quote</button>
              <button type="button" onClick={() => addBlock('image')} className={secondaryClass}><ImageIcon size={14} /> Add Image</button>
            </div>
          </div>

          <button type="submit" disabled={loading} className={`${primaryClass} w-full`}>
            {loading ? "Uploading Article & Images..." : "Publish Article"}
          </button>
        </form>
        {outcome && <div className="mt-4"><Notice tone={outcome.tone}>{outcome.text}</Notice></div>}
      </div>

      {/* PUBLISHED ARTICLES TABLE */}
      <div className="bg-surface-card border border-rule rounded-card overflow-hidden">
        <div className="grid grid-cols-[3fr_1fr_1fr] gap-4 p-4 border-b border-rule text-note display tracking-normal text-fg-secondary bg-surface-card">
          <div>Headline</div><div>Date</div><div className="text-right">Actions</div>
        </div>
        <div className="divide-y divide-rule max-h-[500px] overflow-y-auto">
          {newsList.map(article => (
            <div key={article.id} className="grid grid-cols-[3fr_1fr_1fr] gap-4 p-4 items-center hover:bg-surface-row-hover transition-colors text-sm">
              <div className="font-bold flex items-center gap-3 truncate">
                {article.image_url ? <img src={article.image_url} className="w-10 h-6 object-cover rounded" /> : <div className="w-10 h-6 bg-surface-card rounded flex items-center justify-center"><Newspaper size={12} className="text-fg-secondary"/></div>}
                <span className="truncate">{article.title}</span>
              </div>
              <div className="text-fg-secondary text-xs font-mono">{new Date(article.date).toLocaleDateString()}</div>
              <div className="flex justify-end gap-3">
                <button onClick={() => handleDelete(article.id)} className="text-danger hover:text-danger transition-colors"><Trash2 size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

    </div>
  );
}
