import { describe, expect, it } from 'vitest'
import { pushErrorMessage } from '../web/src/common'

describe('pesan error Web Push', () => {
  it('menjelaskan kegagalan menghubungi layanan push tanpa menampilkan error mentah', () => {
    const error = Object.assign(new Error('Registration failed - push service error'), { name: 'AbortError' })
    const message = pushErrorMessage(error)
    expect(message).toContain('layanan push')
    expect(message).toContain('koneksi atau firewall')
    expect(message).not.toContain('Registration failed')
  })

  it('mengarahkan pengguna saat izin notifikasi ditolak', () => {
    const error = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })
    expect(pushErrorMessage(error)).toContain('pengaturan browser')
  })

  it('mempertahankan pesan kesalahan server yang sudah jelas', () => {
    expect(pushErrorMessage(new Error('Kunci VAPID belum dikonfigurasi di server.')))
      .toBe('Kunci VAPID belum dikonfigurasi di server.')
  })
})
