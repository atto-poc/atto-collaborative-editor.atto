; Finite 128-slot identity universe, no hash collisions or malicious equivocation.
; Each bit is a validated exact operation identity. Payload validation is separate.
(set-logic QF_BV)
(declare-const a (_ BitVec 128))
(declare-const b (_ BitVec 128))
(define-fun delta_ab () (_ BitVec 128) (bvand a (bvnot b)))
(define-fun delta_ba () (_ BitVec 128) (bvand b (bvnot a)))
; Bidirectional exchange refines full set union.
(push)
(assert (or (distinct (bvor a delta_ba) (bvor a b))
            (distinct (bvor b delta_ab) (bvor a b))))
(check-sat)
(pop)
; Delta contains only source identities not present at destination.
(push)
(assert (or (distinct (bvand delta_ab b) (_ bv0 128))
            (distinct (bvand delta_ab (bvnot a)) (_ bv0 128))))
(check-sat)
(pop)
; Idempotence: a fully reconciled receiver needs no repeated delta.
(push)
(assert (distinct (bvand a (bvnot (bvor b delta_ab))) (_ bv0 128)))
(check-sat)
(pop)
; Negative control: a later identity must not imply all earlier ones arrived.
; Source has identities at positions 0 and 2; receiver only has position 2.
(push)
(assert (= a (_ bv5 128)))
(assert (= b (_ bv4 128)))
; An incorrect "highest clock 2 means everything <= 2 delivered" summary.
(define-fun wrong_delta () (_ BitVec 128) (bvand a (bvnot (_ bv7 128))))
(assert (distinct (bvor b wrong_delta) (bvor a b)))
(check-sat)
(pop)
