Feature: Watchlist price drop alerts
  As a player waiting for a good price
  I want an alert when the cheapest offer of a watched item gets cheaper
  So that I can buy it before someone else does, without setting a price myself

  Background:
    Given the trade viewer runs with changing shop data and a controlled clock

  @alerts
  Scenario: A watched item alerts on price drops by default
    Given my watchlist has "elytra"
    And I open the trade viewer
    When I open the watchlist
    Then the price drop alert of "elytra" is on
    And the watchlist explains that drops of 5% or more alert

  @alerts
  Scenario: A cheaper offer shows an alert with the drop
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra dropped 15% from 13 to 11 Diamond at Cheap Wings"
    When I click "Show" on the price alert
    Then the Buying search is "elytra"
    And the trade list shows an "Elytra" trade

  @alerts
  Scenario: The first price seen does not alert
    Given my watchlist has "elytra"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts
  Scenario: A drop of less than 5% does not alert
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 100 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 97 "Diamond"
    Then no price alert is shown

  # The same drop as in "A cheaper offer shows an alert with the drop": only
  # leaving the shop out keeps it quiet
  @alerts @full-chest
  Scenario: A cheaper offer in a shop whose chest is full does not alert
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop whose chest is full starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts @hide
  Scenario: A cheaper offer in a shop I hid does not alert
    Given my watchlist has "elytra"
    And I hid all shops of "Cheapskate" on an earlier visit
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop of "Cheapskate" starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts
  Scenario: The same drop does not alert twice
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    And I dismiss the price alert
    And the shop data changes while the "Elytra" offer stays
    Then no price alert is shown

  @alerts
  Scenario: An offer that sells out and restocks within a day does not alert again
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    And I dismiss the price alert
    And the cheaper "Elytra" offer is gone
    And 1 hour passes
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts
  Scenario: An item with its alert turned off stays quiet
    Given my watchlist has "elytra" with its price drop alert off
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts
  Scenario: Turn a price drop alert off in the watchlist
    Given my watchlist has "elytra"
    And I open the trade viewer
    When I open the watchlist
    And I click the price drop alert of "elytra"
    Then the price drop alert of "elytra" is off

  @alerts
  Scenario: A watchlist with the thresholds and target prices of an older version alerts on drops
    Given my watchlist was saved by an older version with a threshold and a target price on "elytra" and a broken entry
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When I open the watchlist
    Then the watchlist shows "elytra"
    And the watchlist shows "beacon"
    And the price drop alert of "elytra" is on
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra dropped 15% from 13 to 11 Diamond at Cheap Wings"

  @alerts @notifications
  Scenario: Notifications are only requested when I ask
    Given the browser can show notifications
    And my watchlist has "elytra"
    And I open the trade viewer
    When I open the watchlist
    Then notification permission has not been requested
    When I click "Enable notifications" in the watchlist
    Then notification permission has been requested
    And the watchlist says notifications are on

  @alerts @notifications
  Scenario: An alert in a background tab also shows a system notification
    Given the browser can show notifications
    And notifications for price alerts are on
    And my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When the tab goes to the background
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then a system notification "Elytra dropped 15%" opens the "elytra" search

  @alerts @notifications
  Scenario: An alert in the tab in front also shows a system notification and plays a sound
    Given the browser can show notifications
    And notifications for price alerts are on
    And my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra dropped 15% from 13 to 11 Diamond at Cheap Wings"
    And a system notification "Elytra dropped 15%" opens the "elytra" search
    And the alert sound played once

  @alerts
  Scenario: Without system notifications an alert still plays a sound
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then the alert sound played once

  @alerts @notifications
  Scenario: Clicking an alert notification in another window opens its search
    Given my watchlist has "elytra"
    And I open the trade viewer
    When the service worker asks to open the "elytra" search
    Then the Buying search is "elytra"

  @alerts @notifications @error
  Scenario: A browser that cannot show page notifications stops offering them
    Given the browser can only show notifications through a service worker
    And notifications for price alerts are on
    And my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When the tab goes to the background
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra dropped 15% from 13 to 11 Diamond at Cheap Wings"
    When I open the watchlist
    Then the watchlist does not offer notifications

  # The watchlist is drawn again in place: each toggle keeps the focus, and
  # "Turn off notifications", in the place of "Enable notifications", takes it
  @alerts @notifications @keyboard
  Scenario: Turn an alert off and on, and notifications on, by keyboard, the focus kept where I am
    Given the browser can show notifications
    And my watchlist has "elytra"
    And I open the trade viewer
    When I open the watchlist with the keyboard
    And I press Tab until the price drop alert of "elytra" has the focus
    And I press "Space"
    Then the price drop alert of "elytra" is off
    And the price drop alert of "elytra" has the focus
    When I press "Enter"
    Then the price drop alert of "elytra" is on
    When I press Tab until the watchlist's "Enable notifications" has the focus
    And I press "Enter"
    Then notification permission has been requested
    And the watchlist says notifications are on
    And the watchlist's "Turn off notifications" has the focus

  @alerts @touch
  Scenario: On a touch screen an alert's Show is a tap to its search, and the alert toggle is made for a finger
    Given my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra dropped 15% from 13 to 11 Diamond at Cheap Wings"
    When I tap "Show" on the price alert
    Then the Buying search is "elytra"
    When I tap the watchlist button
    Then the price drop alert of "elytra" should be at least 44 pixels tall
    When I tap the price drop alert of "elytra"
    Then the price drop alert of "elytra" is off
