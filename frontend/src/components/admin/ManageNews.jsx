import React, { useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { Newspaper, Trash2, Plus, Image as ImageIcon, Type, Quote, UploadCloud } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { API_BASE_URL } from '../../lib/api';
const API_URL = API_BASE_URL;


export default function ManageNews() {
  const { data: newsResp, refetch: refetchNews } = useApi('/news'); 
  const newsList = newsResp?.data || [];

  const [loading, setLoading] = useState(false);
  const [heroImageFile, setHeroImageFile] = useState(null);
  const [form, setForm] = useState({ title: '', summary: '', category: 'Official Editorial' });
  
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
  const uploadImage = async (file) => {
    if (!file) return null;
    const { data: { session } } = await supabase.auth.getSession();
    const body = new FormData();
    body.append('image', file);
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
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      
      // 1. Upload Hero Image (Now goes to R2!)
      let finalHeroUrl = await uploadImage(heroImageFile);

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
          image_url: finalHeroUrl, 
          content: processedBlocks
        })
      });

      if (res.ok) {
        alert("Article Published!");
        refetchNews();
        setForm({ title: '', summary: '', category: 'Official Editorial' });
        setHeroImageFile(null);
        setContentBlocks([{ id: Date.now(), type: 'paragraph', value: '' }]);
      } else {
        const errData = await res.json();
        alert(`Error: ${errData.message}`);
      }
    } catch (err) {
      alert(err?.message ? `Failed to publish: ${err.message}` : "Failed to publish. Check console.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this article forever?")) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await fetch(`${API_URL}/admin/newsletter?id=${id}`, { 
        method: 'DELETE', 
        credentials: 'include', 
        headers: { 'Authorization': `Bearer ${session?.access_token}` }
      });
      refetchNews();
    } catch (err) {
      alert("Failed to delete.");
    }
  };

  return (
    <div className="p-6 space-y-8 animate-in fade-in duration-500">
      
      {/* THE ARTICLE EDITOR */}
      <div className="bg-surface-card border border-rule rounded-card p-6">
        <h3 className="text-sm display tracking-normal text-fg-muted mb-6 flex items-center gap-2">
          <Newspaper size={16} className="text-accent" /> Write Article
        </h3>
        
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4">
            <input type="text" placeholder="Headline / Title" required value={form.title} onChange={e => setForm({...form, title: e.target.value})} className="w-full bg-surface-input border border-rule rounded-card px-4 py-4 outline-none focus:border-accent text-xl font-bold text-fg" />
            <textarea placeholder="Short Summary (Subtitle)" required value={form.summary} onChange={e => setForm({...form, summary: e.target.value})} className="w-full bg-surface-input border border-rule rounded-card px-4 py-3 outline-none focus:border-accent text-sm text-fg-muted h-20 resize-none" />
            <div className="bg-surface-card border border-rule rounded-card px-4 py-3 flex items-center gap-3">
              <span className="text-note font-bold text-fg-secondary uppercase tracking-normal min-w-[100px]">Category</span>
              <select value={form.category} onChange={e => setForm({...form, category: e.target.value})} className="w-full bg-transparent outline-none text-sm text-fg-muted cursor-pointer [&>option]:bg-surface-card [&>option]:text-fg">
                <option value="Official Editorial">Official Editorial</option>
                <option value="Match Report">Match Report</option>
                <option value="Transfer News">Transfer News</option>
                <option value="Satire">Satire</option>
                <option value="News">News</option>
                <option value="Announcement">Announcement</option>
              </select>
            </div>
            
            <div className="bg-surface-card border border-rule rounded-card px-4 py-3 flex items-center gap-3">
              <span className="text-note font-bold text-fg-secondary uppercase tracking-normal min-w-[100px]">Hero Image</span>
              <UploadCloud size={16} className="text-fg-secondary" />
              <input type="file" accept="image/*" onChange={e => setHeroImageFile(e.target.files[0])} className="w-full text-sm text-fg-secondary file:mr-4 file:py-1 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-surface-card file:text-fg hover:file:bg-surface-row-hover" />
            </div>
          </div>

          <div className="border-t border-rule pt-6 space-y-4">
            <h4 className="text-xs display tracking-normal text-fg-secondary">Article Content</h4>
            
            {contentBlocks.map((block, index) => (
              <div key={block.id} className="relative group bg-surface-card border border-rule rounded-card p-4 transition-all hover:border-rule">
                <button type="button" onClick={() => removeBlock(block.id)} className="absolute -right-2 -top-2 bg-danger text-fg rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"><Trash2 size={12} /></button>
                
                {block.type === 'paragraph' && (
                  <textarea placeholder="Write a paragraph..." required value={block.value} onChange={e => updateBlock(block.id, 'value', e.target.value)} className="w-full bg-transparent outline-none text-sm text-fg-muted min-h-[100px] resize-none" />
                )}
                
                {block.type === 'quote' && (
                  <div className="space-y-2 border-l-4 border-accent pl-4">
                    <textarea placeholder="Enter quote text..." required value={block.value} onChange={e => updateBlock(block.id, 'value', e.target.value)} className="w-full bg-transparent outline-none text-sm italic text-fg min-h-[60px] resize-none" />
                    <input type="text" placeholder="Author / Speaker" required value={block.author} onChange={e => updateBlock(block.id, 'author', e.target.value)} className="w-full bg-transparent outline-none text-xs text-fg-secondary font-bold" />
                  </div>
                )}
                
                {block.type === 'image' && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <ImageIcon size={16} className="text-fg-secondary" />
                      <input type="file" accept="image/*" required onChange={e => updateBlock(block.id, 'file', e.target.files[0])} className="w-full text-sm text-fg-secondary file:mr-4 file:py-1 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-surface-card file:text-fg" />
                    </div>
                    <input type="text" placeholder="Image Caption / Alt Text" required value={block.alt} onChange={e => updateBlock(block.id, 'alt', e.target.value)} className="w-full bg-surface-card border border-rule rounded-input px-3 py-2 outline-none text-xs text-fg-secondary" />
                  </div>
                )}
              </div>
            ))}

            {/* BLOCK CONTROLS */}
            <div className="flex gap-2">
              <button type="button" onClick={() => addBlock('paragraph')} className="flex items-center gap-2 bg-surface-card border border-rule px-4 py-2 rounded-input text-xs font-bold text-fg-secondary hover:bg-surface-row-hover hover:text-fg transition-colors"><Type size={14} /> Add Paragraph</button>
              <button type="button" onClick={() => addBlock('quote')} className="flex items-center gap-2 bg-surface-card border border-rule px-4 py-2 rounded-input text-xs font-bold text-fg-secondary hover:bg-surface-row-hover hover:text-fg transition-colors"><Quote size={14} /> Add Quote</button>
              <button type="button" onClick={() => addBlock('image')} className="flex items-center gap-2 bg-surface-card border border-rule px-4 py-2 rounded-input text-xs font-bold text-fg-secondary hover:bg-surface-row-hover hover:text-fg transition-colors"><ImageIcon size={14} /> Add Image</button>
            </div>
          </div>

          <button type="submit" disabled={loading} className="w-full bg-accent text-fg-on-accent display tracking-normal py-4 rounded-card hover:bg-[#F9D992] transition-colors">
            {loading ? "Uploading Article & Images..." : "Publish Article"}
          </button>
        </form>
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
