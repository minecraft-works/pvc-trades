Feature: Watchlist price alerts
  As a player waiting for a good price
  I want an alert when a watched item is offered at or below my target price
  So that I can buy it before someone else does

  Background:
    Given the trade viewer runs with changing shop data and a controlled clock

  @alerts
  Scenario: Set a target price on a watched item
    Given my watchlist has "elytra"
    And I open the trade viewer
    When I open the watchlist
    And I set the target price of "elytra" to 12 "Diamond"
    Then the watchlist shows "elytra" with "≤ 12 Diamond"
    And the price alert of "elytra" is on

  @alerts
  Scenario: A new offer at my target price shows an alert
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra for 11 Diamond at Elytra Emporium"
    When I click "Show" on the price alert
    Then the Buying search is "elytra"
    And the trade list shows an "Elytra" trade

  @alerts
  Scenario: The same offer does not alert twice
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    And I dismiss the price alert
    And the shop data changes while the "Elytra" offer stays
    Then no price alert is shown

  @alerts
  Scenario: An offer that sells out and restocks soon does not alert again
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    And I dismiss the price alert
    And the "Elytra" offer is gone
    And 1 hour passes
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then no price alert is shown

  @alerts
  Scenario: An offer that comes back after 6 hours alerts again
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When a shop starts selling "Elytra" for 11 "Diamond"
    And I dismiss the price alert
    And the "Elytra" offer is gone
    And 7 hours pass
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra for 11 Diamond at Elytra Emporium"

  @alerts
  Scenario: A watchlist saved by an older version still loads, without alerts until I set them
    Given my watchlist was saved by an older version with "elytra" at -25% and a broken entry
    And I open the trade viewer
    When a shop starts selling "Elytra" for 9 "Diamond"
    And I open the watchlist
    Then the watchlist shows "elytra" with "≤-25%"
    And the watchlist shows "beacon"
    And the price alert of "elytra" is off
    And no price alert is shown
    When I set the target price of "elytra" to 10 "Diamond"
    Then I see the price alert "🔔 Elytra for 9 Diamond at Elytra Emporium"

  @alerts @notifications
  Scenario: Notifications are only requested when I ask
    Given the browser can show notifications
    And my watchlist alerts when "elytra" costs at most 12 "diamond"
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
    And my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When the tab goes to the background
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then a system notification "Price alert: Elytra" opens the "elytra" search

  @alerts
  Scenario: Clearing the target price and threshold turns the alert off
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When I open the watchlist
    And I clear the target price of "elytra"
    Then the price alert of "elytra" is off
    And the price alert of "elytra" cannot be turned on

  @alerts
  Scenario Outline: An invalid target price is not saved
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When I open the watchlist
    And I type "<amount>" as the target price of "elytra" and save
    Then the target price field of "elytra" is marked invalid
    And the saved target price of "elytra" is still 12 "diamond"

    Examples:
      | amount |
      | -5     |
      | 1e     |

  @alerts @notifications
  Scenario: Clicking an alert notification in another window opens its search
    Given my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When the service worker asks to open the "elytra" search
    Then the Buying search is "elytra"

  @alerts @notifications
  Scenario: A browser that cannot show page notifications stops offering them
    Given the browser can only show notifications through a service worker
    And notifications for price alerts are on
    And my watchlist alerts when "elytra" costs at most 12 "diamond"
    And I open the trade viewer
    When the tab goes to the background
    And a shop starts selling "Elytra" for 11 "Diamond"
    Then I see the price alert "🔔 Elytra for 11 Diamond at Elytra Emporium"
    When I open the watchlist
    Then the watchlist does not offer notifications