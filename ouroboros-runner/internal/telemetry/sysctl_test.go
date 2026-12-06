package telemetry

import (
	"encoding/binary"
	"strings"
	"testing"
)

// TestDecodeSysctlUint64 is the byte syscall.Sysctl drops. It strips one trailing NUL,
// which for a little-endian memory size is its (zero) most significant byte, so a
// sixteen-gibibyte Mac's hw.memsize comes back as seven bytes — and must still read as
// sixteen gibibytes.
func TestDecodeSysctlUint64(t *testing.T) {
	encode := func(value uint64) string {
		buffer := make([]byte, 8)
		binary.LittleEndian.PutUint64(buffer, value)
		return string(buffer)
	}
	const sixteenGiB = 16 << 30

	for _, testCase := range []struct {
		name    string
		raw     string
		want    uint64
		wantErr bool
	}{
		{name: "all eight bytes", raw: encode(1<<63 + sixteenGiB), want: 1<<63 + sixteenGiB},
		{name: "the trailing zero dropped", raw: encode(sixteenGiB)[:7], want: sixteenGiB},
		{name: "a value whose top two bytes are zero", raw: encode(1 << 40)[:7], want: 1 << 40},
		{name: "a 32-bit value is not this", raw: "\x00\x00\x00\x04", wantErr: true},
		{name: "nothing", raw: "", wantErr: true},
		{name: "too long", raw: encode(1) + "\x01", wantErr: true},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := decodeSysctlUint64("hw.memsize", testCase.raw)
			if testCase.wantErr {
				if err == nil {
					t.Fatalf("expected an error, got %d", got)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != testCase.want {
				t.Errorf("expected %d, got %d", testCase.want, got)
			}
		})
	}
}

// TestDecodeSysctlCount covers a page count of either width, including the byte
// syscall.Sysctl drops, and the error for any other width naming the sysctl.
func TestDecodeSysctlCount(t *testing.T) {
	const name = "vm.page_purgeable_count"
	le32 := func(value uint32) string {
		buffer := make([]byte, 4)
		binary.LittleEndian.PutUint32(buffer, value)
		return string(buffer)
	}
	le64 := func(value uint64) string {
		buffer := make([]byte, 8)
		binary.LittleEndian.PutUint64(buffer, value)
		return string(buffer)
	}

	for _, testCase := range []struct {
		name    string
		raw     string
		want    uint64
		wantErr bool
	}{
		{name: "4 bytes", raw: le32(0x01020304), want: 0x01020304},
		{name: "4 bytes, trailing zero dropped", raw: le32(123456)[:3], want: 123456},
		{name: "8 bytes", raw: le64(1<<40 + 5), want: 1<<40 + 5},
		{name: "8 bytes, trailing zero dropped", raw: le64(98765)[:7], want: 98765},
		{name: "nothing", raw: "", wantErr: true},
		{name: "two bytes", raw: "\x01\x02", wantErr: true},
		{name: "five bytes", raw: "\x01\x02\x03\x04\x05", wantErr: true},
		{name: "nine bytes", raw: le64(1) + "\x01", wantErr: true},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			got, err := decodeSysctlCount(name, testCase.raw)
			if testCase.wantErr {
				if err == nil {
					t.Fatalf("expected an error, got %d", got)
				}
				if !strings.Contains(err.Error(), name) {
					t.Errorf("error %q does not name %s", err, name)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != testCase.want {
				t.Errorf("expected %d, got %d", testCase.want, got)
			}
		})
	}
}
