package main

import (
	"context"
	"log/slog"
	"net/http"
	"time"
	_ "time/tzdata" // the image has no time zones
)

var brussels = func() *time.Location {
	l, err := time.LoadLocation("Europe/Brussels")
	if err != nil {
		panic(err)
	}
	return l
}()

const summaryTimeout = 4 * time.Second

// Summary is a restaurant at a glance, for the page that lists them all.
type Summary struct {
	At            int64   `json:"at"` // when the restaurant answered
	Down          bool    `json:"down"`
	Ordering      bool    `json:"ordering"` // online orders switched on
	Open          bool    `json:"open"`     // orders can be placed now
	NextOpeningAt *string `json:"nextOpeningAt"`
	Orders        int     `json:"orders"`
	Sales         string  `json:"sales"`
	WaitingSince  *string `json:"waitingSince"` // the order that has waited longest for an answer
	Waiting       int     `json:"waiting"`
	TerminalSeen  *string `json:"terminalSeen"`
	LastZ         *string `json:"lastZ"`
}

const summaryQuery = `query Summary($start: DateTime!, $end: DateTime!, $day: String!) {
	restaurantConfig { orderingEnabled isOrderingCurrentlyOpen nextOpeningAt }
	orderHistory(input: { startDate: $start, endDate: $end, first: 1 }) { summary { totalOrders totalRevenue } }
	pending: orderHistory(input: { status: PENDING, first: 50 }) { orders { createdAt } }
	posDevices { lastSeenAt revokedAt }
	posSalesStats(from: $day, to: $day) { lastBookingDate }
}`

// summary asks one restaurant. When it does not answer, the last known figures come back, marked as such.
func (h *Hub) summary(w http.ResponseWriter, r *http.Request, se *Session) {
	rest, _, ok := h.enter(w, r, se)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), summaryTimeout)
	defer cancel()
	s, err := h.askSummary(ctx, se, rest)
	if err != nil {
		if r.Context().Err() == nil {
			slog.Warn("no summary", "restaurant", rest.Slug, "error", err)
		}
		s = &Summary{}
		if last, ok := h.summaries.Load(rest.Slug); ok {
			*s = *last.(*Summary) //nolint:forcetypeassert // only summaries are stored
		}
		s.Down = true
		reply(w, http.StatusOK, s)
		return
	}
	h.summaries.Store(rest.Slug, s)
	reply(w, http.StatusOK, s)
}

func (h *Hub) askSummary(ctx context.Context, se *Session, rest Restaurant) (*Summary, error) {
	now := h.now().In(brussels)
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, brussels)
	var a struct {
		RestaurantConfig struct {
			OrderingEnabled         bool
			IsOrderingCurrentlyOpen bool
			NextOpeningAt           *string
		}
		OrderHistory struct {
			Summary struct {
				TotalOrders  int
				TotalRevenue string
			}
		}
		Pending struct {
			Orders []struct{ CreatedAt string }
		}
		PosDevices    []struct{ LastSeenAt, RevokedAt *string }
		PosSalesStats struct{ LastBookingDate *string }
	}
	if err := h.query(ctx, se, rest, summaryQuery, map[string]any{
		"start": midnight.Format(time.RFC3339), "end": midnight.AddDate(0, 0, 1).Add(-time.Second).Format(time.RFC3339),
		"day": now.Format(time.DateOnly),
	}, &a); err != nil {
		return nil, err
	}
	s := &Summary{
		At: h.now().Unix(), Ordering: a.RestaurantConfig.OrderingEnabled, Open: a.RestaurantConfig.IsOrderingCurrentlyOpen,
		NextOpeningAt: a.RestaurantConfig.NextOpeningAt, Orders: a.OrderHistory.Summary.TotalOrders,
		Sales: a.OrderHistory.Summary.TotalRevenue, Waiting: len(a.Pending.Orders), LastZ: a.PosSalesStats.LastBookingDate,
	}
	for _, o := range a.Pending.Orders {
		s.WaitingSince = pick(s.WaitingSince, &o.CreatedAt, time.Time.Before)
	}
	for _, d := range a.PosDevices {
		if d.RevokedAt == nil {
			s.TerminalSeen = pick(s.TerminalSeen, d.LastSeenAt, time.Time.After)
		}
	}
	return s, nil
}

// pick returns b when it is better than a, both RFC 3339 times.
func pick(a, b *string, better func(time.Time, time.Time) bool) *string {
	if a == nil || b == nil {
		if a == nil {
			return b
		}
		return a
	}
	ta, errA := time.Parse(time.RFC3339, *a)
	tb, errB := time.Parse(time.RFC3339, *b)
	if errA == nil && errB == nil && better(tb, ta) {
		return b
	}
	return a
}
