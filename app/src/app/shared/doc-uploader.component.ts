import { Component, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { cameraOutline, closeOutline, eyeOutline, imagesOutline } from 'ionicons/icons';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe } from '../core/i18n.service';
import { DocType, VerificationInfo } from '../core/models';
import { UiService } from '../core/ui.service';
import { compressImage } from '../core/util';

const ALL_TYPES: DocType[] = ['DL', 'RC', 'ID', 'VEHICLE'];
const ICON: Record<DocType, string> = { DL: '🪪', RC: '📄', ID: '🆔', VEHICLE: '🛺', SELFIE: '🤳' };

/** Driver document list with Camera / Gallery upload per document. */
@Component({
  selector: 'og-doc-uploader',
  standalone: true,
  imports: [IonIcon, IonSpinner, TranslatePipe],
  template: `
    <input #file type="file" accept="image/*" hidden (change)="onFile($event)" />
    <div class="docs">
      @for (row of rows(); track row.type) {
        <div class="doc" [class]="'doc ' + row.state">
          <span class="ic">{{ icon[row.type] }}</span>
          <div class="info">
            <b>{{ 'doc.' + row.type | t }}</b>
            <small>
              <span class="badge">{{ 'doc.' + row.state | t }}</span>
              @if (!row.required) { • {{ 'doc.optional' | t }} }
            </small>
            @if (row.note) {
              <small class="note">⚠️ {{ row.note }}</small>
            }
          </div>
          <div class="btns">
            @if (busy() === row.type) {
              <ion-spinner name="crescent"></ion-spinner>
            } @else {
              @if (row.state !== 'MISSING') {
                <button (click)="view(row.type)" [attr.aria-label]="'doc.view' | t"><ion-icon name="eye-outline"></ion-icon></button>
              }
              @if (!locked()) {
                <button (click)="pick(row.type, true)" [attr.aria-label]="'doc.camera' | t"><ion-icon name="camera-outline"></ion-icon></button>
                <button (click)="pick(row.type, false)" [attr.aria-label]="'doc.gallery' | t"><ion-icon name="images-outline"></ion-icon></button>
              }
            }
          </div>
        </div>
      }
    </div>
    @if (locked()) {
      <p class="locked">🔒 {{ 'doc.locked' | t }}</p>
    }

    @if (preview()) {
      <div class="preview" (click)="closePreview()">
        <button class="x" aria-label="Close"><ion-icon name="close-outline"></ion-icon></button>
        <img [src]="preview()" alt="" />
      </div>
    }
  `,
  styles: [
    `
      .docs { display: flex; flex-direction: column; gap: 8px; }
      .doc { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 14px; background: #111827; border: 1px solid #374151; }
      .doc.APPROVED { border-color: rgba(34, 197, 94, 0.45); }
      .doc.PENDING { border-color: rgba(250, 204, 21, 0.45); }
      .doc.REJECTED { border-color: rgba(239, 68, 68, 0.6); background: rgba(239, 68, 68, 0.06); }
      .ic { font-size: 22px; width: 28px; text-align: center; flex: none; }
      .info { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .info b { color: #fff; font-size: 14px; }
      .info small { color: #9ca3af; font-size: 12px; }
      .badge { font-weight: 700; }
      .MISSING .badge { color: #9ca3af; }
      .PENDING .badge { color: #facc15; }
      .APPROVED .badge { color: #4ade80; }
      .REJECTED .badge { color: #f87171; }
      .note { color: #fca5a5 !important; }
      .btns { display: flex; gap: 6px; align-items: center; flex: none; }
      .btns button { width: 38px; height: 38px; border-radius: 10px; background: #374151; color: #fff; font-size: 18px; display: grid; place-items: center; }
      .locked { color: #9ca3af; font-size: 12px; margin: 8px 2px 0; line-height: 1.4; }
      .preview { position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.92); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .preview img { max-width: 100%; max-height: 90vh; border-radius: 12px; }
      .preview .x { position: absolute; top: calc(12px + env(safe-area-inset-top)); right: 12px; background: #1f2937; color: #fff; border-radius: 50%; width: 40px; height: 40px; font-size: 24px; display: grid; place-items: center; }
    `,
  ],
})
export class DocUploaderComponent {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private i18n = inject(I18nService);

  info = input.required<VerificationInfo>();
  locked = input(false);
  /** API base: /api/drivers/documents, or /api/dual/documents for a part-timer still in rider mode */
  base = input('/api/drivers/documents');
  /** Show only these documents (default: the four driver documents) */
  types = input<DocType[] | null>(null);
  updated = output<VerificationInfo>();

  readonly icon = ICON;
  busy = signal<DocType | null>(null);
  preview = signal<string | null>(null);
  private fileEl = viewChild.required<ElementRef<HTMLInputElement>>('file');
  private pending: DocType | null = null;

  rows = computed(() => {
    const info = this.info();
    return (this.types() ?? ALL_TYPES).map((type) => {
      const doc = info.documents.find((d) => d.type === type);
      return {
        type,
        required: info.required.includes(type),
        state: (doc?.status ?? 'MISSING') as 'MISSING' | 'PENDING' | 'APPROVED' | 'REJECTED',
        note: doc?.status === 'REJECTED' ? doc.note : '',
      };
    });
  });

  constructor() {
    addIcons({ cameraOutline, imagesOutline, eyeOutline, closeOutline });
  }

  pick(type: DocType, camera: boolean) {
    this.pending = type;
    const el = this.fileEl().nativeElement;
    if (camera) el.setAttribute('capture', 'environment');
    else el.removeAttribute('capture');
    el.value = '';
    el.click();
  }

  async onFile(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    const type = this.pending;
    if (!file || !type) return;
    this.busy.set(type);
    try {
      const image = await compressImage(file);
      const res = await this.api.post<{ status: VerificationInfo['status']; documents: VerificationInfo['documents'] }>(
        this.base(),
        { type, image }
      );
      this.updated.emit({ ...this.info(), status: res.status, documents: res.documents });
      await this.ui.toast(this.i18n.t('doc.uploaded'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async view(type: DocType) {
    try {
      this.preview.set(await this.api.blobUrl(`${this.base()}/${type}/image`));
    } catch (e) {
      await this.ui.error(e);
    }
  }

  closePreview() {
    const url = this.preview();
    if (url) URL.revokeObjectURL(url);
    this.preview.set(null);
  }
}
