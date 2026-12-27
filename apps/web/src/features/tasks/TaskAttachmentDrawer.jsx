import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';

export default function TaskAttachmentDrawer({ task, onClose }) {
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  // 1. Fetch attachments for the current task
  const fetchAttachments = useCallback(async () => {
    if (!task?._id) return;
    try {
      setLoading(true);
      setError(null);
      const res = await apiClient.get(`/task-attachments/task/${task._id}`);
      setAttachments(res.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Attachments could not be loaded. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  }, [task]);

  useEffect(() => {
    fetchAttachments();
  }, [fetchAttachments]);

  // 2. Upload file via Pre-signed S3 Flow
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploading(true);
      setError(null);

      // Step A: Request S3 pre-signed upload URL from backend
      const presignedRes = await apiClient.post('/task-attachments/presigned-upload', {
        taskId: task._id,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
      });

      const { uploadUrl, s3Key } = presignedRes.data?.data || {};

      // Step B: Direct S3 binary upload
      if (uploadUrl) {
        await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
          },
          body: file,
        });
      }

      // Step C: Persist document metadata in MongoDB
      await apiClient.post('/task-attachments', {
        taskId: task._id,
        s3Key,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
      });

      // Clear input and reload
      e.target.value = '';
      fetchAttachments();
    } catch (err) {
      setError(err.response?.data?.message || 'The attachment could not be uploaded. Check the file type and size.');
    } finally {
      setUploading(false);
    }
  };

  // 3. Delete attachment
  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to permanently delete this attachment?')) return;
    try {
      setError(null);
      await apiClient.delete(`/task-attachments/${id}`);
      fetchAttachments();
    } catch (err) {
      setError(err.response?.data?.message || 'Attachment could not be deleted. Refresh the page and try again.');
    }
  };

  if (!task) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end font-sans select-none">
      <div className="bg-white w-full max-w-md h-full p-6 shadow-2xl flex flex-col justify-between border-l border-[#E4E7EC] animate-in slide-in-from-right duration-200">
        
        {/* Header */}
        <div>
          <div className="flex justify-between items-start pb-4 border-b border-[#E4E7EC]">
            <div>
              <span className="text-[9.5px] font-mono text-[#475467] uppercase font-bold tracking-wider">
                DOCUMENT ARTIFACTS // TASK ENCLAVE
              </span>
              <h3 className="text-base font-bold text-[#101828] mt-0.5 truncate max-w-[310px]">
                {task.title}
              </h3>
            </div>
            <button
              onClick={onClose}
              className="text-[#475467] hover:text-[#101828] text-2xl font-mono leading-none cursor-pointer p-1"
            >
              &times;
            </button>
          </div>

          {error && (
            <div className="p-2.5 mt-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded text-xs font-mono">
              ⚠️ {error}
            </div>
          )}

          {/* Upload Button Area */}
          <div className="mt-4 p-4 border border-dashed border-[#E4E7EC] rounded-lg bg-[#F8FAFC] text-center hover:bg-[#EFF4FF] transition-colors">
            <input
              type="file"
              id="drawer-task-file"
              className="hidden"
              onChange={handleFileUpload}
              disabled={uploading}
            />
            <label
              htmlFor="drawer-task-file"
              className="text-xs font-mono text-[#1570EF] hover:underline cursor-pointer block font-bold"
            >
              {uploading ? '⏳ UPLOADING FILE TO CLOUD...' : '+ ATTACH NEW DOCUMENT / IMAGE'}
            </label>
            <span className="text-[10.5px] text-[#475467] block mt-1">
              Supports PDFs, Spreadsheets, Docs, and Images
            </span>
          </div>

          {/* Attachments List */}
          <div className="mt-4 space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
            {loading ? (
              <div className="py-12 text-center text-xs font-mono text-[#475467]">
                Retrieving task artifacts...
              </div>
            ) : attachments.length === 0 ? (
              <div className="py-12 text-center text-xs font-mono text-[#475467] border border-dashed border-[#E4E7EC] rounded">
                No files uploaded for this task yet.
              </div>
            ) : (
              attachments.map((att) => (
                <div
                  key={att._id}
                  className="p-3 bg-white border border-[#E4E7EC] rounded-lg flex items-center justify-between text-xs font-mono shadow-2xs hover:border-[#1570EF]/50 transition-all"
                >
                  <div className="overflow-hidden pr-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E4E7EC] text-[#1570EF]">
                        {att.fileType || 'FILE'}
                      </span>
                      <span className="font-bold text-[#101828] truncate max-w-[190px] block">
                        {att.fileName}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#475467] mt-1">
                      {(att.fileSizeBytes ? att.fileSizeBytes / 1024 : 0).toFixed(1)} KB •{' '}
                      {att.uploadedBy?.name || 'Staff'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {att.viewUrl ? (
                      <a
                        href={att.viewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 bg-[#F8FAFC] border border-[#E4E7EC] text-[#101828] rounded text-[10.5px] font-bold hover:bg-[#EFF4FF] transition-colors"
                      >
                        ↓ Open
                      </a>
                    ) : (
                      <span className="text-[10px] text-[#475467]">Processed</span>
                    )}

                    <button
                      onClick={() => handleDelete(att._id)}
                      title="Delete Attachment"
                      className="px-2 py-1 text-[#EE0000] hover:bg-[#F7D4D6] rounded text-xs cursor-pointer transition-colors"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="pt-4 border-t border-[#E4E7EC]">
          <button
            onClick={onClose}
            className="w-full py-2 bg-[#101828] hover:bg-[#101828] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors"
          >
            Close Enclave
          </button>
        </div>

      </div>
    </div>
  );
}